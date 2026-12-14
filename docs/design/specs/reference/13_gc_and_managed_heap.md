# 第 13 章：托管堆与单线程 GC（Managed Heap & Single-Threaded GC）

> **短代号**：`R13` ｜ **所属篇**：第三篇 · 动态存储域与托管堆 ｜ **成熟度**：现行（同步单线程主体，适用版本：`v0.2`；异步续体帧与并发耦合随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效）
> **定位**：非移动托管堆与单线程 GC 规范——基于五项核心原则：① 非移动标记-清扫（对象地址终身恒定，无疏散搬迁）；② 全语言统一 8B 裸指针表示；③ 影子帧 + 五类复合根精确根枚举（0% 盲扫）与按需代际弱侧表；④ 域私有隔离与无条件 `!Send`（零原子计数、无全局 STW）；⑤ 统一引用计数（无环对象最后强引用消失即析构）与整堆后备追踪回收不可达环，以及终结规则、域结束七步协议与 `gc_policy` 三档策略。
> **引用纪律**：本章为托管堆与单线程 GC 的权威正文；存储卡片见 [`R07 §7`](./07_storage_classes.md)，内存公理见 [`R06 §9`](./06_memory_model_and_axioms.md)（`A9`、`A10`、`A11`、`A13`、`A15`、`A16`），分配器实现候选与运行期库设计见 [`runtime/04`](../runtime/04_gc_dual_mode_engine_rt.md)，异步续体帧根枚举协议见 [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)，语法真值见 [`R14`](./14_grammar_reference.md)，诊断码见 [`R15`](./15_diagnostics_registry.md)，属性见 [`R16`](./16_attributes_registry.md)，内建签名见 [`R17`](./17_builtins_registry.md)。

---

## 1. 统一表示与传参 ABI

### 1.1 唯一 8B 裸指针表示公理

**`gc T` 在全语言一切场合统一表示为 8B 裸指针（64 位目标；32 位目标为指针宽度）。** 栈局部变量、函数参数、返回值、结构体字段、容器元素与 `gc dyn Trait` 的 `data_ptr`，物理上均为指向托管对象载荷的 8B 地址，不存在间接索引与裸指针混用的双轨表示。可空 `gc? T` 以全零地址 `0x0` 实现空位优化（8B 零膨胀，[`R02 §6`](./02_type_system.md)）。

推论：

- **地址稳定**：对象地址终身恒定，裸指针跨分配安全点永不因搬迁失效。
- **可达性由根登记保证（不由地址稳定保证）**：地址恒定只保证指针不因搬迁悬垂；对象不被后备追踪回收的保证来自 §3.1 第 6 条“安全点活跃集公理”——凡跨越分配安全点存活的 `gc` 值必须驻留在已登记的根中。
- **双机制协同生命周期**：无环对象的析构由统一引用计数 `rc` 决定（§2.2、§4）；不可达强引用环由精确根枚举驱动的后备追踪回收（§3、§6）。
- **`gc dyn Trait`**：16B 胖指针 `{ data_ptr: 8B 裸指针, vtable_ptr }`（[`R03 §2`](./03_traits_and_generics.md)），无需特殊槽位协议。

### 1.2 传参 ABI

直接调用、间接调用（`fn` 指针）、`dyn` 虚调用与热替换边界一律传递 8B 裸指针，与 `heap T` 调用约定完全同构：

- **借用传参计数**：仅当借用源是直接、具名且整个借用期内不被消费或覆写的 owning 局部时可免计数（调用方词法根与冻结公理覆盖调用期）；源经过 `gc` 对象字段、容器元素、`@tls`、闭包环境等投影位置时，调用期间持临时保活计数 `KA`（§2.2 第 3 条）。
- **`own` 移交零计数**：`f(own x)` / `return x` 为所有权易主（[`R08 §2.2`](./08_ownership_and_borrowing.md)），`rc` 净零变化。
- **间接与 `dyn` 调用安全**：因对象地址恒定且调用方根（或保活计数 `KA`）覆盖调用全程，无论被调实现是否触发 GC，实参对象均不被回收且地址不变。

---

## 2. 托管堆拓扑、对象头与逻辑堆域

### 2.1 托管对象头 `JnGcHeader`

```c
#define JN_GC_FLAG_MARKED    0x01U        /* 后备追踪标记位（§6） */
#define JN_GC_FLAG_HAS_WEAK  0x02U        /* 曾创建弱引用：销毁时弱表项 gen++（§5） */
#define JN_GC_FLAG_DEAD      0x04U        /* 已析构、待物理归还（§4.3） */
#define JN_GC_FLAG_ACCESSED  0x08U        /* 有活跃访问登记，计数在域级侧表（§8.5） */
#define JN_GC_RC_MAX         0xFFFFFFFFU  /* 计数上限：将越过即撤回递增并报 REFCOUNT_OVERFLOW（§2.2 第 5 条） */

typedef struct JnGcHeader {
    uint32_t rc;          /* 全部强引用计数（§2.2） */
    uint16_t type_idx;    /* 类型描述符表下标：trace_fn / detach_fn / 合成析构（§7） */
    uint8_t  alloc_info;  /* 分配器实现自用（尺寸等级或行跨度，§2.3） */
    uint8_t  flags;       /* JN_GC_FLAG_* */
} JnGcHeader;             /* 8B */
```

- `rc` 的语义不变式为 L0 规范（§2.2）；字段具体宽度、偏移、对齐与 `alloc_info` 编码属实现期布局决策（L2）。

### 2.2 `rc` 语义不变式（`A16`）

本节是 [`R06 §9.2`](./06_memory_model_and_axioms.md) `A16`（强共享边守恒）在托管堆上的具体实现：

$$\text{rc}(obj) \equiv \#\{\,obj\text{ 的强引用持有位置}\,\} \quad (\text{活对象、无进行中的递增时；不含弱引用、不含第 3 条的零计数借用})$$

强引用持有位置包括：局部绑定、无名临时值、复合值字段、容器元素、闭包环境、句柄表载荷、异步帧字段、`@tls static`、其他托管对象或原生对象的字段。

1. **复制即计数**：复制到任意持有位置 `rc++`，持有位置销毁 `rc--`；复合值复制与销毁时对其中每条 `gc` 子边逐一处理。计数函数按类型统一生成（[`R03 §3.2`](./03_traits_and_generics.md) 的 `retain_fn` / `release_fn`，与 `String` 共用类型驱动生成机制），不按语法点逐条列举；`own` 移交零计数；覆写遵循 [`R08 §3.1`](./08_ownership_and_borrowing.md) 覆写三步（求值新值即 `rc++` → 旧值移入临时并写入新值 → 析构临时即旧值 `rc--`）。
2. **归零即析构**：`rc` 归零时立即同步析构（§4.2）。
3. **借用的保活（隐式守卫 `KA`，[`R07 §7`](./07_storage_classes.md) 第 6 行）**：借用源是**直接、具名、整个借用期内不被消费或覆写的 owning 局部**时允许零计数（冻结公理保证该局部在借用期间不变）；借用源经过 `gc` 对象字段、容器元素、`@tls static`、闭包环境或其他投影位置时，借用期间持临时计数（开始 `rc++`、结束 `rc--`）。计数仅保住对象存活，对象内容不被别名改写由 §8.5 访问独占 `KB` 保证。**`v0.2` 实施口径**：首版一律织入 `KA` `retain` / `release` 与 `KB` 访问登记，暂不做 `E-2` / `E-3` 静态消除；与开启 `E-3` 消除相比，唯一可观察差异仅在于 `rc == u32::MAX` 临界边界处可能早一步触发 `REFCOUNT_OVERFLOW`，不破坏任何内存安全公理。
4. **模式绑定**：借用绑定按第 3 条；复制绑定 `rc++`；消费绑定为 `own` 移交（零计数）。
5. **计数溢出**：递增将越过 `JN_GC_RC_MAX` 时撤回本次递增，触发可恢复级故障 **`REFCOUNT_OVERFLOW`**（[`R04 §6`](./04_errors_and_effects.md)），新持有位置不产生；计数永不饱和冻结、永不回绕，拆边与归零恒精确。`upgrade()` 与隐式守卫 `KA` 均适用本条，失败时尚未获取任何见证（§8.5）。
6. **环**：互相引用的不可达对象 `rc` 不归零，由后备追踪回收（§6）。
7. **正确性边界**：少计一次会导致提前析构（UAF）；多计一次会使对象在不可达时滞留至后备追踪回收。因此计数织入须由类型统一生成，编译期消除仅可省去被另一已计数引用覆盖的成对计数。

### 2.3 分配器契约边界

底层分配器结构（如非移动 Immix 块/行拓扑或按尺寸分级自由页，以及中小型对象与大对象 LOS 的划分策略）属实现期可替换组件，详细设计与实测选型见 [`runtime/04`](../runtime/04_gc_dual_mode_engine_rt.md)。语言规范在 L0 层仅对分配器施加四项硬契约：

1. **地址终身稳定**：已分配托管对象自创建至物理归还永不搬迁。
2. **按域隔离**：托管分配与回收严格私有于所属 `JnGcHeapDomain`（§2.4），托管与原生堆仅可共享底层 OS 段供给，各自独占页集合。
3. **原生跨线程释放**：原生堆对象（`heap T`、`String`、`Vec` 缓冲区）支持跨线程释放，不受单线程托管域绑定限制。
4. **内存耗尽语义**：排空待归还队列（§4.3）后仍无法分配时，触发致命级故障 **`OUT_OF_MEMORY`**（[`R04 §6`](./04_errors_and_effects.md)）。

### 2.4 逻辑堆域 `JnGcHeapDomain`、无条件 `!Send` 与 `static` 分流

```c
typedef struct JnGcHeapDomain {
    JnGcShadowFrame*    shadow_top;       /* 影子帧链头（GC 阶段一扫描起点 1，§3） */
    JnGcCompositeRoot*  composite_roots;  /* 复合根双链表头（GC 阶段一扫描起点 2，§3.2） */
    JnGcWeakTable       weak_table;       /* 弱引用按需侧表（§5） */
    JnGcAllocator       heap;             /* 域私有非移动分配器（契约见 §2.3，实现见 runtime/04） */
    JnGcObjQueue        destroy_queue;    /* 连带归零的析构队列（§4.2） */
    JnGcObjQueue        pending_free;     /* 待归还队列：尸体的唯一所有者（§4.3） */
    uint8_t             destroying;       /* 正在处理析构队列（§4.2） */
    uint8_t             in_finalizer;     /* 析构与清扫期间分配不触发收集（§4.2、§6.4） */
} JnGcHeapDomain;
```

- **堆域私有与零原子开销**：`JnGcHeapDomain` 私有于单线程执行上下文（或 `v0.4` 并发下的单个 `ThreadPinned` 线程 / `StrandSerial` 逻辑串行域，[`C01 §2.1`](../candidate/01_concurrency_and_fiber.md)）。`rc` 增减、影子帧链维护与分配全部使用普通非原子指令；收集仅在当前域分配安全点同步触发，无跨线程信号与全局 Stop-The-World。
- **无条件 `!Send`（`E0704`）**：全部 `gc T`、`gc(weak) T`、`gc dyn`、`gc fn` 及传递性包含它们的复合类型一律 `¬Send ∧ ¬Sync`（[`R06 §6.1`](./06_memory_model_and_axioms.md)）。跨线程传递的合法路径仅限 `own heap T`、纯值 `T`、`String` 与 `v0.4` 的 `shared(mode) T`（[`C01 §6`](../candidate/01_concurrency_and_fiber.md)）。
- **模块级 `static` 分流**：全局 `static` 遵循 [`R06 §6.2`](./06_memory_model_and_axioms.md) 分流规则，禁止持有任何托管或域绑定类型（违者报 `E0704`）；托管域级静态根在 `v0.4` 下经 `@tls static` 表达（[`C01 §7.2`](../candidate/01_concurrency_and_fiber.md)），在每个域首次访问时懒初始化并登记根，引用照常计入 `rc`，域结束第 2.3 步析构（§10）。

---

## 3. 精确根枚举协议：影子帧与复合根

**根枚举公理（0% 盲扫）**：后备追踪阶段一的根集合精确等于当前域 `shadow_top` 影子帧链的全部活跃槽位与 `composite_roots` 双链表经 `trace_fn` 穿透的全部强托管槽位之并集。**严禁保守式调用栈扫描**；影子槽直接存放 8B 裸指针，热路径解引用零间接。根漏登记会导致后备追踪误回收存活对象（UAF），故本节全部规则属 L0 公理。

### 3.1 直接根：影子帧 `JnGcShadowFrame`

编译器将函数内全部直接 `gc T` 词法绑定（局部变量、模式绑定、`own` 接收形参及跨安全点临时值）集中布局至栈帧 root 区，函数入口 $O(1)$ 注册、全部退出边 $O(1)$ 摘除：

```c
typedef struct JnGcShadowFrame {
    struct JnGcShadowFrame* prev;   /* 链接到 tls_gc_domain->shadow_top */
    uint32_t count;                 /* 本帧 gc T 槽位数 */
    void*    slots[];               /* count 个槽位，存当前裸指针值（死槽置 NULL） */
} JnGcShadowFrame;

/* 函数序言（编译器织入，O(1)） */
__shadow.prev = tls_gc_domain->shadow_top;
tls_gc_domain->shadow_top = &__shadow;
/* ... 函数体：每个 gc T 绑定的写入同时更新对应 slots[i] ... */
/* 函数尾声（含 return / ? 传播 / 分支汇合全部退出边，O(1)） */
tls_gc_domain->shadow_top = __shadow.prev;
```

1. **槽位即绑定与死槽清零**：每个 `gc T` 词法绑定对应固定槽位；写入或覆写时同步更新槽位；`Moved` 死槽与离开词法生命期的槽位**不晚于其后首个分配安全点置 `NULL`**（[`R08 §2.2`](./08_ownership_and_borrowing.md)），防止残留指针被后备追踪误当存活根。
2. **单向 LIFO 链**：同步 C 栈帧物理地址恒定，单向链即足够；摘除严格与帧销毁同步。
3. **同步帧地址稳定**：同步帧不搬迁，复合根与影子帧节点直接驻留 C 栈安全无虞；异步续体帧由 §3.3 对接 [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)。
4. **与寄存器分配的兼容**：只要在每个分配安全点上活跃槽位保持最新值且死槽不晚于该安全点置 `NULL`，安全点之间允许寄存器缓存与死槽写消除优化。
5. **借用形参登记**：默认借用形参 `x: gc T` 由调用方根覆盖（§1.2），编译器在满足前置条件（实参为具名绑定槽位或已按第 6 条登记的临时值）时**允许**作为可选优化将其排除出本帧 `slots[]`；**`v0.2` 首版不做该豁免，所有借用形参一律登记进本帧影子槽**。
6. **安全点活跃集公理**：在每个分配安全点，所有仍然存活的 `gc` 值——包括无名值（表达式临时值、实参求值中间值、正在返回的值、方法链临时接收者、构造中已求值但复合值尚未成形的字段、作借用实参或模式/遍历宿主的临时值）——必须位于已登记的根中。凡定义与最后使用之间存在至少一个分配安全点（含被调函数内部安全点）的无名 `gc` 值，须分配帧内临时槽；含 `gc` 的无名复合值同理登记为复合根。
7. **逐变量先析构、再摘根**：作用域退出时按 LIFO 对每个变量**先执行析构、再摘除其根**（影子槽置 `NULL` 或摘除复合子节点），两步之间不得出现分配安全点；禁止在析构其余变量之前整体摘除本帧根登记（防止前序析构钩子触发收集时未析构变量失去根）。

### 3.2 复合根 `JnGcCompositeRoot`（五类有效宿主）

凡内部传递性包含强托管引用 `gc U` 的复合类型（满足 `GcTrace(T)` / `MayContainStrongGc(T)`，[`R03 §4.1`](./03_traits_and_generics.md)、§9），其内部 `gc U` 槽位统一存 8B 裸指针且照常计入 `rc`（§2.2）；外层宿主通过 `JnGcCompositeRoot` 双链表登记，供后备追踪经 `trace_fn` 穿透。仅含 `gc(weak) U` 的复合体（如 `Vec<gc(weak) Observer>`）满足 $\neg\text{GcTrace}$，零复合根登记。

```c
typedef void (*JnGcVisitFn)(void** slot_addr);
typedef void (*JnGcTraceFn)(void* obj_or_var, JnGcVisitFn visit);

typedef struct JnGcCompositeRoot {
    void*                     var_addr; /* 宿主地址（提前 drop / own 移走则清空内容，trace_fn 见空即返） */
    JnGcTraceFn               trace_fn; /* 编译器为该宿主类型生成的精确穿透追踪函数（§7） */
    struct JnGcCompositeRoot* prev;     /* 双向链表前驱 */
    struct JnGcCompositeRoot* next;     /* 双向链表后继 */
} JnGcCompositeRoot;
```

五类有效复合根宿主：

1. **同步栈帧局部复合变量**（如 `var v: Vec<gc Node>`，以及含 `gc` 捕获的**栈闭包环境**与跨安全点的**无名复合值**）：声明或构造时头插入链；词法退出边或 `drop v` 时经 `prev` / `next` 以 $O(1)$ 独立摘除当前节点（任意顺序摘除，不误剪内层节点）。中途 `own v` 移交时不摘除节点，而是将源槽控制块原地清零（不释放已移交缓冲区，`trace_fn` 见空安全返回），由接收方接力；覆写遵循 [`R08 §3.1`](./08_ownership_and_borrowing.md) 覆写三步。
2. **异步续体帧复合字段**（*随 `v0.4` [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md) 生效*）：帧内嵌 `JnGcCompositeRoot` 节点在帧创建时登记，析构时逐字段先析构后摘根（§3.3）。
3. **`@tls static`**（*随 `v0.4` [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) 生效*）：复合与直接 `gc T` 的 `@tls static` 均在当前域首次初始化时登记为根，至域结束协议第 3 步撤销（§10）；引用照常计入 `rc`。
4. **纤程局部区 `FiberLocal<T>`**（*随 `v0.4` [`C01 §7.2`](../candidate/01_concurrency_and_fiber.md) 生效*）：`T` 满足 `GcTrace` 时，纤程控制块的局部区随纤程登记、随纤程结束摘除；`ThreadLocal<T>` 禁止域绑定类型（`E0713`，[`R06 §6.3`](./06_memory_model_and_axioms.md)）。
5. **句柄表**（整张域统一句柄表，[`R12 §2.1`](./12_handle_and_runtime_borrow.md)）：随句柄表创建整体登记，追踪时遍历全部占用表项（含 `Live` 与 `Deferred`），按表项 `type_id` 调用该类型的 `trace_fn`（不含 `gc` 的类型 `trace_fn` 为空）；随句柄表销毁摘除。因整张句柄表整体作为第 5 类复合根，主柄 `handle(own) T` 本身不是 `MayContainStrongGc`，无需经主柄索引二次追踪，其析构由宿主合成析构级联触发。

> 注：`BumpArena` 与托管堆完全解耦（[`R11 §7.2`](./11_arena_domain.md)），域内禁止存放 `gc U`（`E0327`），因此 Arena 不是复合根宿主。

### 3.3 异步续体帧根枚举接口（*随 `v0.4` [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md) 生效*）

在 `v0.4` 并发纤程扩展下，跨越 `.await` 挂起点的局部托管变量打包进地址终身恒定的异步状态机帧 `<Fn>_Frame`：帧内直接 `gc T` 字段连续布局为影子槽数组并在创建（含冷纤程打包）时向当前堆域注册一次，复合字段内嵌 `JnGcCompositeRoot` 同步登记；正常退出与取消路径（`ACTION_CANCEL`）严格遵循 §3.1 第 7 条“逐字段先析构、再摘根”纪律并按状态机当前状态追踪。完整协议规范见 [`C01 §1.6`](../candidate/01_concurrency_and_fiber.md)。

### 3.4 根种子化（后备追踪阶段一入口）

```c
static void jn_gc_seed_roots(JnGcHeapDomain* dom) {
    /* 1. 影子帧链：逐帧逐槽标记（0% 盲扫） */
    for (JnGcShadowFrame* f = dom->shadow_top; f != NULL; f = f->prev) {
        for (uint32_t i = 0; i < f->count; i++) {
            if (f->slots[i] != NULL) jn_gc_visit_slot(&f->slots[i]);
        }
    }
    /* 2. 复合根双链表：trace_fn 精确穿透 */
    for (JnGcCompositeRoot* r = dom->composite_roots; r != NULL; r = r->next) {
        if (r->var_addr != NULL) r->trace_fn(r->var_addr, jn_gc_visit_slot);
    }
}
```

时间复杂度为 $O(|\text{影子槽总数}| + |\text{复合根数}| + \text{根首次触边数})$，与 C 调用栈深度及非托管原生堆体积无关。

---

## 4. 生命周期：引用计数与立即析构

### 4.1 计数织入点

| 事件 | 动作 | `rc` 变化 |
| :--- | :--- | :---: |
| 创建 `new gc T { … }` | 构造事务（[`R08 §3.2`](./08_ownership_and_borrowing.md)）：先求值全部字段至临时，再分配移入 | 初始 `1` |
| 复制到任何持有位置（局部、字段、容器元素、闭包环境、句柄表载荷、异步帧字段、`@tls static`） | 按类型调用 `retain_fn`（复合值逐 `gc` 子边） | `++` |
| `own` 移交（参数、返回、移入容器） | 源位置失效 | `0` |
| 借用：直接、具名、借用期不变的 owning 局部 | 无（`v0.2` 首版按 §2.2 第 3 条仍走 `KA`） | `0`（优化后） |
| 借用：投影位置（`gc` 字段、容器元素、`@tls`、闭包环境等） | 隐式守卫 `KA`：开始 `retain`、结束 `release`（§8.5） | 借用期 `+1` |
| 任一 `++` 将越过 `JN_GC_RC_MAX` | 撤回本次递增，报 `REFCOUNT_OVERFLOW`（§2.2 第 5 条） | 不变 |
| 覆写 | 覆写三步：`retain` 新值 → 写入 → `release` 旧值 | 新 `++`、旧 `--` |
| 持有位置销毁（作用域出口、`drop x`、容器移除、宿主析构） | 按类型调用 `release_fn` | `--`，归零即 §4.2 |
| `w.upgrade()` 成功 | 返回新强引用 | `++` |
| `obj.weak()` | 置 `HAS_WEAK`、登记弱侧表 | `0` |

- **`drop x`**：执行 `rc--`，归零则立即析构，否则对象由其他强引用继续保活（[`R08 §3.4`](./08_ownership_and_borrowing.md)）。
- **句柄表载荷含 `gc`**：载荷内 `gc` 字段与其他位置同样计数，同时句柄表作为第 5 类复合根供后备追踪（§3.2）。

### 4.2 归零与立即析构

```c
static void jn_gc_release(void* obj) {
    if (obj == NULL) return;
    JnGcHeader* hdr = jn_gc_hdr(obj);
    if (--hdr->rc > 0) return;
    if (hdr->flags & JN_GC_FLAG_HAS_WEAK) jn_gc_weak_table_invalidate(obj); /* 归零即弱项失效，防止后续钩子经 upgrade() 复活 */
    jn_gc_destroy_queue_push(obj);                                          /* 显式队列迭代，防止深链爆栈 */
    if (tls_gc_domain->destroying) return;                                  /* 已在析构循环中：交由外层循环接手 */
    tls_gc_domain->destroying = 1;
    while (!jn_gc_destroy_queue_empty()) {
        void* cur = jn_gc_destroy_queue_pop();
        JnGcHeader* h = jn_gc_hdr(cur);
        h->flags |= JN_GC_FLAG_DEAD;                                        /* 1. 置尸体状态（§4.3）；弱项已在入队时失效 */
        jn_gc_synth_destroy(cur);                                           /* 2. 合成析构：原生 teardown + 不含 gc 字段的钩子（§9）；
                                                                                  每条强 gc 子边调用 jn_gc_release（归零者入队） */
        jn_gc_pending_free_push(cur);                                       /* 3. 移交待归还队列（§4.3） */
    }
    tls_gc_domain->destroying = 0;
}
```

- **终结期防重入**：析构循环期间置 `in_finalizer = 1`，其中的托管分配不触发收集。含 `gc` 的类型无用户钩子（§9），析构期间运行的用户代码仅来自不含 `gc` 的字段类型钩子。
- **钩子故障四步处置**：当 `jn_gc_synth_destroy(cur)` 中某个字段钩子触发可恢复级故障时，绝不直接展开跳出循环，而依次执行：
  1. 按 [`R04 §6.6`](./04_errors_and_effects.md) 完成 `cur` 剩余字段的析构，并将 `cur` 推入 `pending_free`；
  2. 当前执行单元转入故障拆除态；
  3. 在拆除态下排空 `destroy_queue`；若其间再次出现可恢复级故障，按 [`R04 §6.6`](./04_errors_and_effects.md) 升格为致命级 **`FAULT_DURING_TEARDOWN`** 并立即中止（不再析构当前对象剩余字段与队列余项，未完成项按 §10 三层续点保留并记录诊断；自身已登记为致命级的故障照报原名并立即中止）；
  4. 无论首次故障排空完成还是致命中止，**均须复位 `destroying = 0`**，再继续展开。

### 4.3 尸体状态与待归还队列

1. **`JN_GC_FLAG_DEAD`**：析构开始即置位；置位后对象退出后备追踪可标记集合、域结束“剩余对象”枚举与一切计数操作。
2. **`pending_free` 待归还队列**：是尸体的唯一所有者，只执行物理归还（不运行钩子、不释放强边）；对象地址仅在物理归还后才可复用。
3. **归还时机与 OOM 前置**：不承诺具体物理归还时机（实现可立即、分批或按内存压力排空）；**分配失败前必须先排空 `pending_free`，排空后仍失败才判定 `OUT_OF_MEMORY`**；域结束第 6 步强制排空（§10）。
4. **描述符常驻**：类型描述符静态常驻，尸体在物理归还前始终可查其描述符。

### 4.4 三种计数 / 拆边原语

| 原语 | 使用时机 | 改真实 `rc` | 可触发立即析构 |
| :--- | :--- | :-: | :-: |
| `release` | 真实强引用消失（§4.1） | 是（`--`） | 是 |
| `detach_edge` | 后备追踪清扫时拆白对象强边（§6.4） | 仅指向存活对象时 `--` | **否** |
| `trial_decrement` / `restore` | 试删除环收集可选实验原型（不属本规范正文） | 仅试验计数 | 否 |

编译器为每个满足 `MayContainStrongGc(T)` 的类型同时生成只读 `trace_fn` 与可变 `detach_fn`（§7）。

### 4.5 对象生命周期流转

| 阶段 | `rc` | 行为 |
| :--- | :--- | :--- |
| 创建、复制、移交、借用 | 按 §4.1 | — |
| 最后一个强引用消失 | `→ 0` | 立即析构（§4.2），置 `DEAD`，进入 `pending_free` |
| 不可达强引用环 | `> 0` | 后备追踪：失效弱项 → 拆边（§6.4）→ 原生 teardown → 置 `DEAD` → 进入 `pending_free` |
| 物理归还 | — | 内存与地址可复用 |

---

## 5. 代际弱引用 `gc(weak) T`：按需侧表

### 5.1 类型、内建空值、表示与 C15 规范化

- **`gc(weak) T`**：8B 纯值 `JnWeakGcRef { entry_idx: u32, gen: u32 }`，满足 `TrivialCopy`（拷贝与销毁零指令、零 RC 开销）、`ArenaStorable`、`DomainBound`、`¬Send ∧ ¬Sync`。内层要求 `T: Boxable`（禁止 `gc(weak) dyn` / `gc(weak) fn` / `gc(weak) T?`，源码写出报 `E0304`，泛型实例化报 `E0305`；[`R02 §8`](./02_type_system.md)）。禁止 `new gc(weak)`（报 `E0307`）、禁止 `drop w`（报 `E0221`）、禁止作 `impl` 目标（报 `E0516`）。
- **内建 `null` 与 `Default` / `Clone`**：`gc(weak) T` 自身内建空值，空值哨兵为 `entry_idx = u32::MAX`（`gen = 0`），零位宽膨胀；内建满足 `Default`（返回 `null`）与 `Clone`（按位拷贝），可用 `null` 字面量初始化或赋空（如 `pub parent: gc(weak) DomNode = null`）。
- **禁止外层冗余可空 `gc(weak)? T`**：源码及非泛型别名展开中书写 `gc(weak)? T` 报 **`E0353_REDUNDANT_GC_WEAK_NULLABLE`**；无约束泛型外层 `T?` 代入 `gc(weak) U` 在实例化点报 `E0305`。
- **C15 观测规范化判空与 `Eq`**：
  - `w == null` / `w != null` 与 `w1 == w2` / `w1 != w2`（及 `w1.eq(w2)`）均为普通布尔判等（不改变静态类型、不加窄化锁）：先对两操作数执行 C15 观测规范化（失效弱引用按空值处理并可将当前槽位写回 `entry_idx = u32::MAX`），再比较 `{ entry_idx, gen }`——`null` 与已失效弱引用互判相等。不实现 `Hash` 与 `Ord`，其单调跳变受控例外登记于 [`R03 §1.2`](./03_traits_and_generics.md)；
  - 对 `gc(weak) T` 写 `w is null` 或 `match w { null -> ... }` 报 **`E0345_TYPE_MISMATCH`**（提示改用 `w == null` / `w != null`，[`R02 §6`](./02_type_system.md)）。
- **默认零开销**：从未调用过 `.weak()` 的托管对象零弱表项、零额外标记开销。

```c
typedef struct JnGcWeakEntry {
    void*    obj_ptr;   /* 目标对象载荷地址；对象销毁时置 NULL 且 gen++ */
    uint32_t gen;       /* 32 位 ABA 代际号 */
    uint32_t next_free; /* 空项 freelist 链 */
} JnGcWeakEntry;        /* 16B */

typedef struct JnGcWeakTable {
    JnGcWeakEntry* entries;  /* 只增不缩；空项 freelist 复用 */
    uint32_t       capacity;
    uint32_t       free_head;
} JnGcWeakTable;

typedef struct JnWeakGcRef {
    uint32_t entry_idx;  /* 所属域弱侧表项下标；u32::MAX 表示内建 null */
    uint32_t gen;        /* 创建时快照的代际号 */
} JnWeakGcRef;           /* 精确 8B，TrivialCopy */
```

### 5.2 内建操作（闭集）

1. **降级 `obj.weak() -> gc(weak) T`**（要求 `T: Boxable`）：置对象头 `JN_GC_FLAG_HAS_WEAK`，在当前域 `JnGcWeakTable` 注册或复用该对象唯一表项 `{ obj_ptr, gen }`，返回 `{ entry_idx, gen }` 快照。绝不改变 `rc`，因此弱回指不成强引用环。
2. **升级 `w.upgrade() -> gc? T`**（直接作用于 `gc(weak) T`，无需先判空）：先查 `w.entry_idx == u32::MAX`（空则返 `null`），再做 $O(1)$ ABA 校验 `entry.gen == w.gen && entry.obj_ptr != NULL`（对象 `rc` 归零入队 §4.2 或后备追踪冻结白集合 §6.4 第 3 步时即失效其弱项）；存活则 `rc++`（溢出报 `REFCOUNT_OVERFLOW`）并登记影子槽，返回非空 `gc T`；失效则按 C15 规范化槽位并返回 `null`。
3. **活性探测 `w.is_alive() -> bool`**：只读校验 `entry_idx`、`gen` 与 `obj_ptr != NULL`，不改 `rc`；空或失效按 C15 规范化并返回 `false`。
4. **身份判等 `w1.eq(w2) -> bool`（`==` / `!=`）**：见 §5.1 C15 规范化判等。

```c
void* jn_gc_upgrade_weak(JnWeakGcRef* w) {
    if (w->entry_idx == UINT32_MAX) return NULL;
    JnGcWeakEntry* e = &tls_gc_domain->weak_table.entries[w->entry_idx];
    if (e->gen != w->gen || e->obj_ptr == NULL) {
        w->entry_idx = UINT32_MAX;  /* C15 观测规范化 */
        w->gen = 0;
        return NULL;                /* ABA：对象销毁后 gen 已递增 */
    }
    jn_gc_retain(e->obj_ptr);       /* 升级产物是新的强引用：rc++ */
    return e->obj_ptr;
}
```

### 5.3 架构性质与边界

- **$O(1)$ 弱失效**：对象 `rc` 归零入队（§4.2）或冻结进白集合（§6.4 第 3 步）时，若置 `HAS_WEAK` 即执行 `entry->gen++`、`entry->obj_ptr = NULL` 并回收表项至 freelist，零弱表扫描。
- **1:1 表项不变量**：同一对象任一时刻至多占用一个弱表项（多次 `.weak()` 复用同项）；对象到表项的反向定位方式属实现期选择（[`runtime/04`](../runtime/04_gc_dual_mode_engine_rt.md)）。
- **免复合根与域绑定**：纯弱容器满足 $\neg\text{GcTrace}$（§3.2）；`gc(weak) T` 无条件 `!Send`（`E0704`），`.upgrade()` 全程无锁非原子。
- **代际号饱和即永久退役**：弱表项 `gen` 达 `u32::MAX` 后不再归还 freelist、永不复用（[`R06 §9.2`](./06_memory_model_and_axioms.md) `A11`），彻底杜绝回绕。

### 5.4 典型范式：双向树免入环

```jenny
// 带 parent 弱回指的 DOM / AST 树：父→子强引用、子→父弱引用（gc(weak) 内建 null），无环，整树在最后引用消失时立即析构（§4.2）
pub struct DomNode {
    pub id: i64
    pub parent: gc(weak) DomNode = null  // 弱回指：内建 null，不计入父节点的 rc，不成环
    pub children: Vec<gc DomNode>        // 强引用持有子节点：每个子节点 rc = 1
}

pub fn build_and_drop_dom() -> i64 {
    val root = new gc DomNode { id: 1, parent: null, children: Vec.new() }
    val child = new gc DomNode { id: 2, parent: root.weak(), children: Vec.new() }
    root.children.push(own child)   // own 移交：child 的 rc 仍为 1，持有者从局部变为容器元素
    return root.children.len()
} // 函数退出：root 的 rc → 0 立即析构 → 容器元素 release → child 的 rc → 0 立即析构（§4.2）
```

---

## 6. Mark-Sweep 后备追踪收集流水线

### 6.1 触发策略

1. **水位线触发**：当前域分配器无法从既有空闲空间满足请求时，在当前域的**分配安全点**（由编译器根据函数分配副作用推导闭包识别）同步触发收集（仅当前域、无 STW）。具体水位线阈值与堆增长策略属实现期调优参数（[`runtime/04`](../runtime/04_gc_dual_mode_engine_rt.md)）。
2. **终结期防重入**：析构与清扫期间置 `in_finalizer = 1`，其中的托管分配绝不重入触发收集。

### 6.2 阶段一：精确根种子化

按 §3.4 遍历 `shadow_top` 影子帧链与 `composite_roots` 复合根双链表（0% 盲扫），将全部待追踪项压入显式堆工作栈 `MarkStack`，C 调用栈深度严格 $O(1)$。

### 6.3 阶段二：`MarkStack` 穿透追踪

```c
static void jn_gc_visit_slot(void** slot_addr) {
    void* obj = *slot_addr;
    if (obj == NULL) return;
    JnGcHeader* hdr = jn_gc_hdr(obj);
    if (hdr->flags & JN_GC_FLAG_MARKED) return;   /* 已标记 */
    hdr->flags |= JN_GC_FLAG_MARKED;
    jn_alloc_mark_extra(obj, hdr->alloc_info);    /* 分配器自用附加标记（如行标记，LOS 跳过） */
    jn_gc_mark_stack_push(obj);
}
```

主循环弹出 `{ ptr, trace_fn }`：若 `trace_fn != NULL`（经 `jn_gc_mark_stack_push_custom` 压入的非 GC 原生盒或容器工作项）则直接调用；否则查 `g_jn_gc_type_table[hdr->type_idx].trace_fn`。对象地址恒定，无转发或改写分支。

### 6.4 阶段三：两遍清扫与逐对象提交

1. **标记集合**：阶段一、二只标记未置 `DEAD` 的活对象；尸体不进入任何集合。
2. **冻结白集合**：置 `in_finalizer = 1`；冻结白集合 $W =$ 未标记且未置 `DEAD` 的对象（全部不可达环及下游）。
3. **先失效 $W$ 全部弱项**：此后对 $W$ 中对象的 `upgrade()` 一律返回 `null`。
4. **拆边遍**：对 $W$ 中每个对象经 `detach_fn` 遍历其强 `gc` 槽位（含经独占原生盒、容器缓冲区与擦除描述符的穿透）。`detach_fn` 只将强 `gc` 槽置空，不析构、不释放原生壳：
   - 指向存活对象（已标记）：真实 `rc--` **恰好一次**后清槽（存活对象必存在来自根的已计数强引用支撑，拆去来自 $W$ 的边后不会归零；若归零属致命内部不变式破坏）；
   - 指向 $W$ 中对象：只清槽，不维护计数；
   - 弱引用不参与。
5. **原生 teardown 遍**：对 $W$ 中每个对象运行合成析构的剩余部分（强 `gc` 槽已清零，原生字段、容器缓冲区与不含 `gc` 的字段类型钩子照常执行，§9）。
6. **提交尸体**：$W$ 中对象在原生 teardown 完成时即提交——置 `JN_GC_FLAG_DEAD` 并推入 `pending_free`（§4.3）。
7. **复位**：清除存活对象 `JN_GC_FLAG_MARKED` 位，恢复 `in_finalizer = 0`。

**逐对象提交（`A13`）**：第 4 步（拆边遍）与第 5 步（原生 teardown 遍）各自按对象推进并记录进度；对象在原生 teardown 完成时即提交为 `DEAD` 并进入 `pending_free`。若清理期间发生故障转入续做，已提交对象绝不重做，已清槽边不重复 `release`；因第 5 步钩子仅属不含 `gc` 的类型，拆边一半的对象不可被任何用户代码观察（§9 第 5 条），无需复活检测。

### 6.5 L2 性能目标（全部为目标值，待实测）

| 指标 | 目标值（待实测） | 备注 |
| :--- | :--- | :--- |
| 分配快路径 | 洞内碰撞 3 条指令（Immix 候选，**目标值（待实测）**） | 分配器按实测选定（[`runtime/04`](../runtime/04_gc_dual_mode_engine_rt.md)） |
| 根枚举开销 | 0% 盲扫；热路径解引用零间接 | 结构性性质 |
| 无环对象释放 | 最后一个强引用消失时立即析构；物理归还时机不承诺 | 统一引用计数（§2.2、§4） |
| 暂停时间 / 吞吐 | **目标值（待实测）** | 随 C99 运行期原型对照实测 |
| 长稳碎片堆膨胀比 | **< 1.5×**（分配/释放抖动 30 分钟等效量，**目标值（待实测）**） | 超标时在非移动分配器候选间重选；不以对象搬迁换碎片率（§2.3） |
| 弱引用默认开销 | 未调用 `.weak()` 的对象 0 成本 | 侧表按需分配 |

---

## 7. `trace_fn` 与 `detach_fn` 全类型合成法则

编译器对全部满足 `MayContainStrongGc(T)`（§9 第 1 条）的类型自动生成覆盖相同范围的只读 `T_trace(void* ptr, JnGcVisitFn visit)` 与可变 `T_detach(void* ptr, JnGcDetachFn on_edge)`。

**按类型的完备义务**：

- 凡 `MayContainStrongGc(T)` 为真的类型，必须同时具备覆盖相同范围的 `trace_fn` 与 `detach_fn`；
- 凡以原始缓冲保存 `T` 的白盒类型，在 `MayContainStrongGc(T)` 时二者必须覆盖**全部活槽**；
- 擦除类型描述符必须同时携带二者（规则 7）。

`trace_fn` 与 `visit` 均为纯只读内存遍历器：严禁分配托管对象、修改根链表或重入触发 GC。七条归纳合成法则：

1. **直接托管引用（`gc U` 与 `gc? U`）**：槽位非空（`gc? U` 空位为 `0x0`）时调用 `visit((void**)slot_addr)`。
2. **独占原生盒（`heap B` / `heap? B`）—— 显式工作栈防爆栈**：严禁 C 栈递归调用 `B_trace`；非空时经 `jn_gc_mark_stack_push_custom(self->b, B_trace)` 压入 `MarkStack` 后立即返回，绝不对 `heap B` 自身地址调用 `visit`（其前方无 `JnGcHeader`）。
3. **内联结构体 / 元组 / 定长数组**：对全部满足 `GcTrace` 的成员依次调用各自 `trace_fn`（编译期有限嵌套深度，C 栈 $O(1)$）。
4. **带标签 `enum` / `T?` / `T ! E`**：先读判别式，仅追踪当前活跃变体中满足 `GcTrace` 的载荷字段。
5. **内建白盒容器**（如 `Vec<T>`、`SlotBuf<T>`、`InlineBuf<T, const N>`，以及 `v0.4` 的 `CompletionFuture` / `CompletionSender` 结果槽与 `LocalChannel` 环形缓冲；纯 `.jn` 标准库容器如 `VecDeque` / `HashMap` / `LruCache` 按规则 3 普通 `struct` 字段归纳）：遍历活跃 `[0..len)` 元素或已占用槽位——元素为 `gc U` 时 `visit(&buf[i])`，元素为嵌套复合类型时压入 `MarkStack`（或对扁平内联类型直接展开），严禁将内层容器头当托管指针传给 `visit`。`InlineBuf<T, const N>` 的 `trace_fn` 与 `detach_fn` 严格只遍历 `[0, len)` 活前缀，绝不接触未初始化尾部 `[len, N)`；`pop` / `remove` / `clear` / `truncate` / `drop` 先缩减 `len` 并清零腾空槽位。
6. **栈闭包环境**：编译器生成的闭包环境结构按其捕获项逐项适用规则 1–5；含 `gc` 捕获时按 §3.2 第 1 类登记为复合根。
7. **擦除类型**：`heap fn` 环境盒头部与 `heap dyn Trait` 的 `VTable` 头部（[`R03 §2.2`](./03_traits_and_generics.md)）同时携带具体类型的 `trace_fn` 与 `detach_fn`（不含 `gc` 时为 `NULL`，零成本）；持有擦除类型的位置一律经头部描述符追踪。

- **`String` 零追踪**：`String` 堆母串驻留原生堆，不是托管边，`trace_fn` 不追踪 `String` 内部指针。
- **错误值不含托管引用**：错误载荷限定 `TrivialCopy ∧ Send`（[`R04 §2.2`](./04_errors_and_effects.md)），`parent` 链亦只含平凡载荷，错误类型不满足 `GcTrace`，无需任何根登记或追踪穿透。
- **`SlotBuf<gc U>` 与 `InlineBuf<gc U, N>`**：均按规则 5 同步生成 `trace_fn` 与 `detach_fn`（`SlotBuf` 遍历已占用槽位，`InlineBuf` 仅遍历 `[0, len)` 活前缀）。

---

## 8. 托管对象禁创视图（`E0215`）、槽位 `for` 脱糖与访问独占

### 8.1 `E0215` 条款全文

- **直接创建禁令（`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`）**：禁止从 `gc T` 托管对象（含经 `gc T` 路径到达的字段与内部容器，如 `gc_obj.items.as_slice()`、`gc_obj.title.as_str()`，以及经 `gc` 路径擦除为栈 `dyn` / `mut dyn` / 栈闭包接口 `fn`）创建任何 `IsView` 视图（[`R09 §1`](./09_views_and_origin.md)）。
- **调用点变体**：同步调用的实参路径穿过 `gc`，且被调方摘要存在 `Place(p) → d` 边（视图会经该形参流出，[`R09 §4.2`](./09_views_and_origin.md)）时，在调用点报 `E0215`；不流出视图的调用（如 `len(g.items)`）不受影响。`v0.4` `async` 调用的同类实参以调用方见证锚定根 `{w}` 为来源令牌。

### 8.2 多别名绕过冻结论证

尽管托管对象地址终身恒定，禁创视图条款仍必须保留，原因与对象移动无关，而在于词法名冻结对可变多别名宿主不完备：

1. **`gc T` 是可变 `SharedValue`**：[`R09 §3.2`](./09_views_and_origin.md) 的活跃区间源冻结依赖“源为唯一所有者，按绑定名静态冻结即完备”。若允许 `s = gc_obj.items.as_slice()`，别名 `b = gc_obj` 仍可执行 `b.items.push(own n)` 触发 `Vec` 缓冲区 `realloc`，直接使视图 `s` 悬垂。
2. **`for` 容器冻结同样按名冻结**：[`R08 §4.4`](./08_ownership_and_borrowing.md) 对栈上独占 `Vec<gc Node>` 完备，但对经 `gc T` 路径到达的容器 `gc_obj.items` 可被任意别名绕过，故须由 §8.3 槽位索引脱糖承接。

### 8.3 合规遍历范式：`GcTrace` 容器的槽位索引 `for` 脱糖

为使 `for child in gc_obj.items { ... }` 与 `for k, v in gc_obj.table { ... }` 免视图、免错误通道自然可用，编译器在类型层照常解析 `iterate(self)` 签名，在降级阶段对满足 `GcTrace` 的容器及 `gc T` 成员路径上的 `for` 循环执行槽位索引脱糖（以下 `__` 前缀原语为编译器内部降级示意，非用户可写语法）：

```text
// 1. 线性序列容器脱糖（单堆域串行下 __idx < c.len() 与取元素之间无挂起点，0 <= __idx < len 恒成立）：
var __idx: i64 = 0
while __idx < gc_obj.items.len() {
    val child: gc Node = gc_obj.items.__get_unchecked(__idx)  // 提取即建立词法根（影子槽 + rc++）
    process(child)
    __idx += 1
} // 本轮迭代末尾释放 child 词法根

// 2. 关联容器脱糖：按物理桶槽位扫描已占用槽位，0 视图、0 临时堆分配、0 错误通道：
var __slot: i64 = 0
while __slot < gc_obj.table.__slot_cap() {
    if gc_obj.table.__is_slot_occupied(__slot) {
        val k: K       = gc_obj.table.__slot_key_unchecked(__slot)
        val v: gc Node = gc_obj.table.__slot_val_unchecked(__slot)
        process_kv(k, v)
    }
    __slot += 1
}
```

- **按每轮是否借用判定访问登记**：元素按复制提取（`gc`、`SharedValue`、`TrivialCopy`）时每轮不跨用户代码持有借用，不登记 `KB` 访问；元素为 `UniqueMove` 时每轮绑定为跨越循环体的借用，按 §8.5 在容器所在的 `gc` 对象上登记读访问 `KB`。
- **内存安全保证**：全程不产生 `IsView` 视图；即便循环体内经别名修改容器导致 `realloc`，下一迭代读取最新 `len()` / `__slot_cap()`，且当轮元素受词法根保护。

### 8.4 首版不放宽只读视图

首版维持 §8.1 全禁，不开放“源有词法根且容器只读时允许借视图”的只读放宽：放宽依赖别名分析证明容器结构只读，而视图不持计数无法保活，常规只读遍历已由 §8.3 槽位索引脱糖覆盖。

### 8.5 `gc` 域访问独占（隐式守卫 `KA` / `KB`）

为防止借用经 `gc` 路径到达的位置期间被另一别名覆写字段、析构旧值导致借用悬垂，借用点所在代码生成隐式守卫局部（[`R06 §9.2`](./06_memory_model_and_axioms.md) `A9` / `A10`、[`R08 §3.2`](./08_ownership_and_borrowing.md)）：

1. **隐式守卫双能力**：
   - **`KA` 保活**：对目标对象 $O$ 持一次强引用（`rc++`）并以直接 `gc` 槽登记为根；源为直接具名且借用期不变的 owning 局部时允许零计数优化（§2.2 第 3 条）；
   - **`KB` 访问**：在 $O$ 上登记读访问（可叠加）或写访问（独占）；
   - **锚定对象 $O$**：取借用路径上**最后一条共享边**进入的 `gc` 对象（被借位置从 $O$ 出发只经所有权边，任何破坏它的写入必经 $O$）；
   - **适用借用闭集**：方法接收者（含对 pointee 整体）、默认只读传参、`mut` 传参、模式借用绑定、经 `gc` 路径的可空窄化（窄化区间即借用区间）、闭包借用捕获、`for` 借用遍历（§8.3 内建容器及下方用户 `iter fn` 条款）。**经 `gc` 路径到达的任何位置（含字段位置）均不得擦除为栈 `dyn` / `mut dyn`，一律报 `E0215`**；
   - **用户 `iter fn` 经 `gc` 路径的整段 `for` `KB` 保护、与 `§8.3` 差异及与 `§8.1` `E0215` 分工（[`R01 §6.2`](./01_declarations_expressions_and_control_flow.md)）**：
     - 若用户 `iter fn` 产出视图且 `YieldOrigin` 含经 `gc` 路径传入的接收者或借用实参，仍由 §8.1 调用点变体静态拒绝报 **`E0215_VIEW_FROM_MANAGED_OBJECT_FORBIDDEN`**，不降级为运行期 `KB`；
     - 若产出非视图元素（无论 `TrivialCopy`、`SharedValue` 还是 `UniqueMove`），只要接收者或任一只读借用实参的路径穿过至少一条 `gc` 共享边（含 `gc T` 自动脱壳），编译器在 `for` 根作用域入口为路径上最后一条共享边进入的托管对象 $O$ 自动登记整段 `for` 寿命的读访问 **`KB`**（于正常结束、`break` / `return` / `?` / 故障退出按 LIFO 释放）；因用户 `iter fn` 体可任意持有跨 `yield` 借用，其循环体内修改 $O$ 的**任意字段**（如 `for x in g.ring { g.total += x }` 或别名 `g2.total += x`）均受阻——同绑定词法可判写入静态报 `E0202`/`E0106`，别名写入在运行期触发可恢复故障 **`RUNTIME_BORROW_VIOLATION`**（与内建 §8.3 复制型元素槽位脱糖不登记 `KB` 区分）；
   - **获取与释放序**：`KA` 先于 `KB` 获取；`KA` 计数将越界时直接报 `REFCOUNT_OVERFLOW`（未获取任何见证），`KB` 冲突或读计数溢出时回滚 `KA`；释放严格逆序，在守卫的每个运行析构出口恰好一次（[`R08 §4.7`](./08_ownership_and_borrowing.md)）。赋值经 `gc` 路径时，写侧守卫在右值求值后、写入前获取（[`R08 §3.1`](./08_ownership_and_borrowing.md)）。
2. **冲突检查**：以下操作须先检查目标 `gc` 对象已登记访问再执行——经任意 `gc` 引用写入字段（覆写、`take()`、写 `null`，即写检查点）、进入 `mut` 借用（`mut` 方法或 `mut` 传参）、登记新访问。读-写或写-任意冲突在破坏前触发可恢复级故障 **`RUNTIME_BORROW_VIOLATION`**，读计数满后再登记触发 **`BORROW_COUNT_OVERFLOW`**（调试构建记录两次访问的源码逻辑位置）。持有写访问的代码经自身借用写入（如 `mut self` 内 `self.x = …`）不冲突。
3. **静态消除规则（[`R07 §12.2`](./07_storage_classes.md)）**：
   - **`E-1`**：写检查点的检查**永不消除**；
   - **`E-2`**：借用可省去 `KB` 登记，当且仅当区间内不运行用户代码，且不含任何类型可能等于 $O$ 类型的 `gc` 对象上的写检查点（含 [`R07 §12.3`](./07_storage_classes.md) 白盒写原语足迹）；
   - **`E-3`**：`KA` 零计数条件同理，区间内不含借用路径上各 `gc` 对象类型的写检查点（`v0.2` 首版按 §2.2 第 3 条暂不启用 `E-2` / `E-3` 消除）；
   - 编译期可证必然冲突的同对象静态 `mut` 借用与写入交叠，直接在编译期拒绝（[`R06 §9.4`](./06_memory_model_and_axioms.md) `A15`）。
4. **物理载体**：对象头标志 `JN_GC_FLAG_ACCESSED`（§2.1）配合域级稀疏侧表（地址 → 读计数 / 写标记，与 [`R12 §6.2`](./12_handle_and_runtime_borrow.md) 载体 (a) 同一机制）；写入路径快路径仅查标志位，侧表非原子。
5. **`gc dyn` 向下转型**：`if d is Button(b)`（`d: gc dyn P`）中，`b` 是 `retain` 得到的独立 `gc Button`，而非借用绑定（[`R03 §2.3`](./03_traits_and_generics.md)）。
6. **`take()` 四前提**：允许 `g.slot.take()`（`slot: heap? U`），属写检查点受第 2 条检查，且须满足：① 旧值立即成为唯一临时根；② 别名可观测到 `null` 前字段已呈合法 `null` 态；③ 读出与置空之间无分配安全点且不运行钩子；④ 宿主后续合成析构只看到 `null`。
7. **存储类别即声明与成本说明**：访问独占属 `gc` 存储域的定义语义，写出 `gc T` 即声明接受其见证（[`R12 §5.1`](./12_handle_and_runtime_borrow.md)）；调试审计报告列出全部隐式守卫点位。每个跨越用户代码的 `gc` 借用对应一次登记与注销、每次经 `gc` 路径写入查一次标志位，具体运行期开销属 L2 **目标值（待实测）**。

---

## 9. 终结规则

1. **谓词 `MayContainStrongGc(T)`**：按结构归纳——`gc U` 为真；`struct`、`enum`、元组、数组、容器按成员；擦除类型（`heap fn`、`heap dyn`）保守为真，除非构造点可证明捕获/具体类型不含 `gc`；泛型在定义处与实例化后各查一次。**同一谓词**统一决定 `trace_fn` / `detach_fn` 生成、复合根登记与第 2 条钩子禁令。
2. **钩子禁令（`E0213` / `E0226`）**：满足 `MayContainStrongGc(T)` 或 `TreeOnly(T)` 的类型**不得定义用户 `pub fn drop(own self)` 钩子**，违者报 **`E0213_DROP_HOOK_ON_GC_TYPE`**（[`R06 §9.3`](./06_memory_model_and_axioms.md) `A12`）；满足 `IsView(T)` 的类型同样不得定义（报 `E0226`，[`R08 §3.4`](./08_ownership_and_borrowing.md)）。编译器合成析构与容器原生 teardown 不受影响（`Vec<gc T>`、`HashMap<K, gc V>` 正常可用）。
3. **用户泛型实例化复查**：定义了自定义 `drop` 钩子的用户泛型类型，在实例化后若满足 `MayContainStrongGc` 或 `TreeOnly` 即在实例化点报 `E0213`；需持有 `gc` 的用户容器应基于标准库容器或 `SlotBuf` 组合、不自定义钩子。
4. **资源包装范式**：需要清理外部资源（如文件、连接）时，将资源封装于不含 `gc` 的独立包装类型中由其 `drop` 钩子负责（如 `gc` 对象持有 `heap File` 字段）；依赖图拓扑的注销逻辑应改为显式 `close()` 方法。
5. **三路径安全论证**：
   - **立即析构（§4.2）**：对象不属于任何白集合，运行的钩子只属不含 `gc` 的类型，至多访问存活对象；
   - **后备追踪清扫（§6.4）**：钩子只属不含 `gc` 的类型，从 `self` 出发不可达任何 `gc` 对象；经根可达的对象均已标记不在 $W$ 中；经弱引用升级已于第 3 步全部失效得 `null`。因此**没有任何用户代码能观测到 $W$ 中的对象**，原生资源释放顺序不影响安全，亦不可能复活白对象；
   - **域结束（§10）**：根撤销后由第 4 步“封闭域入口”补齐上述封闭性。
6. **无终结期副作用禁区**：因终结期运行的用户钩子只属不含 `gc` 的类型，允许其执行 `IO` 等副作用（如关闭句柄）；分配受 `in_finalizer` 约束不重入触发收集；钩子仍不得挂起（`E0222`，[`R08 §3.4`](./08_ownership_and_borrowing.md)）。
7. **`ThreadLocal<T>` 拦截**：`ThreadLocal<T>` 检查 `DomainBound(T)`（涵盖 `gc`、`gc(weak)`、`handle(own)`、`handle`、`borrow`、`arena` 族、`BumpArena`），违者报 `E0713`（[`R06 §6.3`](./06_memory_model_and_axioms.md)）。
8. **备选方案记录**：允许钩子但禁止钩子经 `gc` 引用读取其他对象的 `AccessGC` 限制留作未来评估备选（当前不采用）。

---

## 10. 域结束协议（7 步序与三层续点）

本节是域结束协议的唯一权威出处（[`R07`](./07_storage_classes.md) 各存储卡片第 14 行均引用本节）。正常结束（进程/线程/Strand 结束）与故障拆除（[`C01 §11.3`](../candidate/01_concurrency_and_fiber.md)）共用以下 7 步序。正常结束任一步发生可恢复级故障时，从当前续点无缝转为同一域的故障拆除（[`R04 §6.3`](./04_errors_and_effects.md)），不重做已完成项。

**三层续点（`A13`，[`R06 §9.3`](./06_memory_model_and_axioms.md)）**：各步按“阶段 → 工作项 → 字段展开”三层推进。首次可恢复级故障完成当前项后继续其余项（已完成项不重做、未完成项不跳过）；再次遇可恢复级故障升格为致命级 **`FAULT_DURING_TEARDOWN`**，未完成项按确定规则保留并记录诊断，不宣称完成全部语义清理或内存归还。第 3、4、6、7 步不运行任何用户代码。

**`v0.2` 单线程触发点**：① `main` 正常返回或顶层错误返回走正常域结束，第 1 步退化为主帧 LIFO 析构；② 顶层未捕获的可恢复级故障转入同一域的故障拆除；③ 参考运行时为每个 `test` 用例创建并完整销毁独立 `JnGcHeapDomain`。

1. **终止纤程与栈帧**：按 LIFO 顺序（并发下按结构化父子次序，子任务先于父帧）析构全部帧局部，计数随之下降、无环对象立即析构；`v0.4` 并发下每个纤程析构完帧局部后按初始化逆序析构 `FiberLocal`，逐项先标记“已析构”再析构，此后访问报致命级 **`DOMAIN_SEALED_ACCESS`**。
   - **第 1 步完成后，本域全部运行期借用计数必为零**：包括句柄表项 `borrow`、`gc` 访问侧表、Arena 读者计数 `KR` 与 `rcheck` 侧表（隐式守卫仅为帧局部，显式 guard 与冷 `Fiber` 均属 `TreeOnly` 只驻留树形存储，随第 1 步析构完毕）。第 2 步起以此为前置不变式。
2. **析构域局部存储（严格按以下三小步依次执行）**：
   1. **句柄表 `Destroying` → `Drained`**（[`R12 §2.2.1`](./12_handle_and_runtime_borrow.md)）：全部占用表项（含 `Live` 与 `Deferred`）按表项序号升序逐项处理（以当前对象字段展开为续点），进入 `Destroying` 后 guard 归还仅减计数不触发析构，级联析构已处理项静默忽略；全部处理后进入 `Drained`，**表头保留至第 7 步**，`Drained` 后全部句柄操作安全返回（`get`/`get_mut` 得 `HandleError.Invalid`、`==` 判全部弱柄相等、`is_borrowed` 为 `false`、`.weak()` 仅复制 `{idx, gen}`）。合法程序中此时表项计数必为 0；计数非零仅作防御分支并保留表头与被跳过对象。
   2. **封闭前后备追踪**：在 `gc_policy = "cyclic"`（默认）下且本域曾分配 `gc` 对象时，执行一次 §6.2–§6.4 常规后备追踪（成本属 L2 **目标值（待实测）**）；此时 `@tls static` 仍完整，因句柄表销毁或早先不可达的环在此回收。**在 `gc_policy = "rc_only"` 下（Debug 与 Release 均）跳过本小步**（§11.4、§11.5）。
   3. **析构 `@tls static`**（*随 `v0.4` [`C01`](../candidate/01_concurrency_and_fiber.md) 生效*）：按初始化逆序逐项封闭——析构前先标记“已析构”，此后访问报致命级 **`DOMAIN_SEALED_ACCESS`** 且不重新初始化；第 2 步开始后对从未初始化的 `@tls static` 发起首次懒初始化同样报 `DOMAIN_SEALED_ACCESS`。（全局 `static` 永不析构。）
3. **撤销根登记**：撤销全部根登记，仅**保留**第 2.1 步防御分支中保留的句柄表复合根（Arena 表不含 `gc`，无复合根）。
4. **封闭域入口**：此后一切句柄操作按 `Drained` 返回（`get` / `get_mut` 得 `HandleError.Invalid`，`new handle` 维持致命级 `HANDLE_POOL_DESTROYING`），访问 `@tls static` 或 `FiberLocal` 触发致命级 **`DOMAIN_SEALED_ACCESS`**（阻止第 5 步非 `gc` 钩子经域入口拿到白对象，闭合 §9 第 5 条安全论证）。
5. **最终清扫（按 `gc_policy` 三分支执行，§11）**：
   - **`cyclic` 模式**：先从第 3 步保留复合根标记得已标记集（合法程序为空集），再冻结 $W =$ 未标记且未 `DEAD` 的对象，按 §6.4 第 3–6 步失效弱项、拆边、原生 teardown；$W$ 指向被保留闭包的边按存活对象处理。第 2.2 步后仍残留的环只可能是挂在 `@tls` 上于第 2.3 步失根者，其钩子访问 `@tls` 即致命（已接受边界）；
   - **`rc_only` Debug / 测试构建**：排除第 3 步保留闭包后，若域内 `debug_live_list` 非空，残余对象 100% 属存活至域结束的强引用环或其强引用下游——运行 Tarjan SCC 报轻微级故障 **`GC_CYCLE_LEAK_DETECTED`**（开启 `--strict-gc-cycles` 时按可恢复/测试失败拦截），随后按上款拆边并执行原生 teardown 保证测试进程干净退出（§11.4）；
   - **`rc_only` Release 构建**：**置为空操作**——不追踪、不拆边、不析构残余强引用环对象，登记为 [`R06 §9.2`](./06_memory_model_and_axioms.md) `A10` 受控例外（§11.5）。
6. **排空待归还队列**：排空 `pending_free`，物理归还全部尸体内存。
7. **清空元数据**：释放工作栈、弱侧表、分配器页元数据、第 2.1 步保留至今的**句柄表表头**，以及本堆域的 **Arena 表残留项**（[`R11 §3.2`](./11_arena_domain.md)，确保第 5 步清扫中运行的 `BumpArena_drop` 访问的始终是有效表）。若防御分支保留了句柄表且其可达 `BumpArena`，则句柄表与 Arena 表一并保留至进程结束。此后严禁再访问该域。

---

## 11. 编译策略（`gc_policy`）与跨界强环

### 11.1 三档策略矩阵与配置入口

包清单 `Tapestry.toml` 的 `[build]` 表（[`R05 §3.3`](./05_modules_blueprints_and_stdlib_surface.md)）与编译器命令行参数 `--gc-policy=<mode>` 提供封闭三档策略 **`"cyclic" | "rc_only" | "forbid"`**：

| 策略档位 | 编译期静态行为 | 调试版运行期（Debug / `spindle test` / `jrt`） | 发布版运行期（Release） |
| :--- | :--- | :--- | :--- |
| **`cyclic`**（默认） | 常规托管堆检查；**对 `gc ↔ handle(own)` 跨界强环仍报 `W0308`** | `rc == 0` 立即析构 + 后备追踪与第 2.2 / 5 步回收环 | `rc == 0` 立即析构 + 影子栈 / 复合根 + 后备追踪 |
| **`rc_only`** | 开启 §11.3 强引用类型图 $G_S$ 静态检查，对**纯 `gc` 强环与跨界强环**均报非阻断警告 **`W0308_GC_POTENTIAL_STRONG_CYCLE`**（同构自递归提示可用 `[build] warn_gc_self_cycles = false` / `--allow-gc-self-cycles` 静默，`@safe` 不可消） | `rc == 0` 立即析构 + **跳过第 2.2 步与运行期后备追踪** + **第 5 步残余环检出报轻微级 `GC_CYCLE_LEAK_DETECTED`**（`--strict-gc-cycles` 升格拦截），随后拆边清理 | **0 Tracing GC**：物理裁除影子栈、复合根、`trace_fn` / `detach_fn`、后备追踪器与 `debug_live_list`；第 2.2 / 5 步为空操作（保留 `rc`、按需弱表与 `KA` / `KB`；登记为 `A10` 受控例外） |
| **`forbid`** | **全目标传染**：根包及全部可达依赖模块 / 单态化实例中出现任何 `gc T` / `gc? T` / `gc(weak) T` / `gc dyn` / `gc fn` 或 `new gc` 一律报 **`E0520_GC_FORBIDDEN_BY_POLICY`** | 无 `gc` 运行时 | **0 Managed Heap**：物理裁除全部 `gc` 运行时（含 `rc`、弱表与 `KA` / `KB`） |

### 11.2 跨包统一有效策略与缓存键铁律

1. **根包有效策略全域统一**：同一次目标构建中，根包与全部传递依赖包按同一有效 `gc_policy` 编译（CLI `--gc-policy` 覆盖根包 `Tapestry.toml [build].gc_policy`，缺省为 `"cyclic"`；若某依赖包自身声明 `gc_policy = "forbid"`，该依赖包源码内不得使用 `gc`）。
2. **严禁跨策略混链**：`(gc_policy, build_profile)` 必须纳入 `.jncache`、单态化缓存、`.jnsum` 与目标码 ABI 指纹；严禁将 `rc_only` Release 目标码（不含影子帧 / `trace_fn`）与 `cyclic` 目标码链接入同一程序。

### 11.3 强引用类型图 $G_S$、Tarjan SCC 与跨界强环

编译器在单态化后构造强引用有向图 $G_S = (V, E_{\text{gc}} \cup E_{\text{own}})$：

- **顶点集 $V$**：全部单态化具名复合类型实例（`struct` / `enum`）及四类擦除载体（`gc fn(Sig)`、`heap fn(Sig)`、`gc dyn Trait`、`heap dyn Trait`）；
- **强托管边 $E_{\text{gc}}$**：类型持有 `gc U` / `gc? U` / `gc fn(Sig)` / `gc dyn Trait`（含经元组、`[N]X`、`X?`、`X ! E` 与内建白盒容器 `Vec` / `SlotBuf`；纯 `.jn` 标准库容器按普通 `struct` 字段归纳），以及 `new gc fn[copy/own caps](...)` 捕获点与 `gc dyn Trait` 擦除点指向其强持有目标的边；
- **强拥有穿透边 $E_{\text{own}}$**：类型经内联字段/载荷、元组、`[N]X`、`X?`、`X ! E`、`heap U` / `heap? U`、**主柄 `handle(own) U` / `handle(own)? U`**（虽非 `MayContainStrongGc`，仍为唯一所有权强边）或白盒容器，以及 `heap fn` / `heap dyn` 捕获/擦除点指向 $U$ 的边；
- **非强边（不入 $E$）**：`gc(weak) U`、弱柄 `handle U`、`arena` 族与 `BumpArena`、`raw U`、`shared(mode, weak) U`。

在 $G_S$ 上运行 Tarjan SCC，**仅对内部含至少一条 $E_{\text{gc}}$ 边的 SCC（或单节点自环）** 触发非阻断警告 **`W0308_GC_POTENTIAL_STRONG_CYCLE`**（纯 `heap` / `handle(own)` 自递归不误报）：

1. **全部 `gc_policy` 档位均报（级别 1）——`gc ↔ handle(own)` 跨界强环**：SCC 同时含至少一条 $E_{\text{gc}}$ 边与至少一条 `handle(own)` 边。因整张句柄表在域存续期为第 5 类复合根（§3.2），常规后备追踪无法打断该环，直至域结束第 2.1 步句柄表 `Destroying` 时才被动解开（[`R12 §2.2.1`](./12_handle_and_runtime_borrow.md)），因此在全部策略档位均提前报 `W0308`。
2. **仅 `rc_only` 档位报——纯 `gc` 强环**：
   - **级别 1（高置信度）**：跨类型强环、闭包 `new gc fn[copy c](...)` 强捕获宿主环、`gc dyn` 擦除强环；输出最短环链与字段/捕获点位置，提示改用 `gc(weak)` 或显式置 `null` 拆边；
   - **级别 2（同构自递归提示）**：仅由单节点自环 $T \xrightarrow{\text{gc}} T$ 构成且不属更大 SCC（如树形 `DomNode`）；可用 `[build] warn_gc_self_cycles = false` 或 `--allow-gc-self-cycles` 静默，**不可用 `@safe` 消警**。

### 11.4 调试版第 5 步环检出与三类盲区

- **零假阳性检出**：`rc_only` Debug / 测试构建为每个存活 `gc` 对象记录逻辑源码分配点与 `debug_live_list` 链表（Release 0 字节）；域结束跳过第 2.2 步、走完第 1 / 2.1 / 2.3 / 3 / 4 步并排除防御保留闭包后，凡残余 $\neg\texttt{DEAD}(o) \land \text{rc}(o) > 0$ 者 100% 属未解开的强引用环或其下游——第 5 步运行 Tarjan SCC 输出轻微级故障 **`GC_CYCLE_LEAK_DETECTED`**（仅用逻辑源码点位，不用裸地址）。
- **严格模式**：默认记录事件并继续；开启 `--strict-gc-cycles` 时按可恢复级/测试失败拦截。
- **三类盲区（不承诺零漏报）**：① 测试未覆盖的执行路径；② 长生命周期不退出的域；③ 域结束前已被手动置 `null` 或在第 2.1 步句柄表销毁时顺手解开的 `gc ↔ handle(own)` 跨界环（由编译期 `W0308` 兜底）。
- **报告后清理与无手动 API**：报告后按 §10 第 5 步拆边并执行原生 teardown 以确保测试进程与泄漏检测器干净退出；`v0.2` 不提供运行中途手动查环 API。

### 11.5 发布版物理裁剪与调试 / 发布差异契约

- **Release 物理裁剪**：`rc_only` Release 关闭影子帧、`composite_roots`、`trace_fn` / `detach_fn`、后备追踪器与 `debug_live_list`，域结束第 2.2 / 5 步为空操作，仅保留 `rc`、`JnGcWeakTable` 与 `KA` / `KB`。
- **可观察差异契约**：
  1. 无环对象（含弱回指树与已手动拆开的环）：Debug 与 Release 均在 `rc == 0` 立即析构，零差异；
  2. `gc ↔ handle(own)` 跨界环：域存续期均泄漏，第 2.1 步句柄表销毁时连带释放，零差异；
  3. 存活至域结束的纯 `gc` 强环：Debug 第 5 步报 `GC_CYCLE_LEAK_DETECTED` 后拆边并运行环上非 `gc` 字段的用户 `drop` 钩子；Release 第 5 步空操作，环对象及其持有的原生资源与非 `gc` 钩子永不析构（登记为 [`R06 §9.2`](./06_memory_model_and_axioms.md) `A10` 受控例外；核心内存安全 $\Omega_1$–$\Omega_4$ 仍守恒）。启用 `rc_only` 的程序不得依赖调试版第 5 步拆边触发的任何 `drop` 副作用。

---

## 12. 编译期静态防线与运行时协同总结

| 编号 | 规则 | 机制 | 解决的问题 |
| :---: | :--- | :--- | :--- |
| 1 | **统一 8B 裸指针 + 影子帧 / 复合根精确根枚举** | `JnGcShadowFrame` 链 + `JnGcCompositeRoot` 五类宿主双链表 + `trace_fn` | 0% 盲扫；回收同堆环与 `gc ↔ heap` / `gc ↔ Vec` 跨堆环；热路径零间接 |
| 2 | **直接具名源借用零 RC（优化）+ `own` 易主零 RC** | 调用方根覆盖调用期（投影源持 `KA` 临时计数，§2.2 第 3 条）；[`R08 §2.2`](./08_ownership_and_borrowing.md) | 减少冗余计数；间接与 `dyn` 调用因地址恒定天然安全 |
| 3 | **统一引用计数 + 后备追踪** | 类型驱动 `retain` / `release`、归零立即析构、尸体状态与 `pending_free`；不可达环由后备追踪拆边回收 | 无环对象确定性析构；不可达环由追踪兜底（`rc_only` Release 依 §11.5 裁剪） |
| 4 | **8B 代际弱引用（按需侧表）** | `JnWeakGcRef { entry_idx, gen }` + `JnGcWeakTable` ABA 校验与饱和退役 | 回指边不成环（整树立即释放）；拷贝零开销；销毁 $O(1)$ 失效、默认零成本 |
| 5 | **跨堆所有权隔离（`E0208`）** | `own` 操作数路径穿过 `gc` 引用时禁止单独移出任何字段（宿主独占时归 `E0214`，两码按宿主是否共享互斥分界，[`R08 §3.3`](./08_ownership_and_borrowing.md)）；经 `gc` 路径对 `heap? U` 执行 `take()` 合法并受 §8.5 写检查点保护 | 合成析构与拆边释放 `heap U` 时杜绝 Double-Free |
| 6 | **终结规则（`E0213`）+ `in_finalizer` 防重入** | `MayContainStrongGc` 或 `TreeOnly` 类型禁自定义 `drop` 钩子（定义处 + 实例化复查，§9）；终结期分配不重入收集 | 终结期用户代码不可达白对象；析构与清扫无重入风险 |
| 7 | **托管对象禁创视图（`E0215`）+ 槽位 `for` 脱糖 + 访问独占（`KA` / `KB`）** | §8.1–§8.5 禁创视图与栈 `dyn`、槽位索引脱糖、经 `gc` 路径借用登记 `KA` / `KB` 与别名写检查点 | 杜绝可变多别名绕过冻结公理引发的视图与借用悬垂；遍历免宿主错误通道 |
| 8 | **显式存储（`E0216`）、无条件 `!Send` 与 `static` 分流（`E0704`）** | 签名显式区分 `T` / `heap T` / `gc T` / `gc(weak) T`；全局 `static` 禁域绑定类型；域级静态根归 `@tls static`（`v0.4`） | 封死跨线程数据竞争与全局 `static` 跨域穿透 |
