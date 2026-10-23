# Jenny vNext 规范 · 04：Arena 双轨（`*in(local) T` 隐式帧栈 vs `*in(arena) T` 显式 `BumpArena`）

> **层级**：vNext 候选（deferred 特性回归时的目标文本），节内标注 L0（公理）/ L1（表面）/ L2（性能目标）。**MVP 准出前编译器不实现本卷任何特性。本卷是评审与纸面推演对象，不是实现依据。**
> **验证状态**：**全卷草案**——本卷性质为**固化已有机制为专卷**（非新设计）：全部已落锤条款逐条溯源至下方出处；凡规范未写死的细节一律标 🔬 并指回 [`mvp/specs/core/00_memory_model.md`](../../mvp/specs/core/00_memory_model.md) 附录 B 第 3 条（Arena 卷缺位登记）。L2 性能数字一律为**目标值（待实测）**；每章附本节验证状态行。
> **机制权威出处**：
> - 主出处：[`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) §3.2 第 3 条（`BumpArena` 复合根宿主：`*in(arena) T` / 容器 `.in_arena`、`gc_trace_head` 追踪链、三步严格析构序）；
> - 内存模型定位：[`mvp/specs/core/00_memory_model.md`](../../mvp/specs/core/00_memory_model.md) §1 域表 Arena 行、§2.2 析构两阶段 Arena 条款、§4.1 引用矩阵 Arena 行、§7.1 域亲和落锤（2026-10-22）；
> - Origin 与视图联动：[`mvp/specs/core/03_views_and_origin.md`](../../mvp/specs/core/03_views_and_origin.md) §1.3（视图元素容器 deferred 与回归条件）、附录 A（`{arena}` 根、跨区域写入先序律按旧卷 §5.2 加回）。
> **旧卷出处映射**：
> - 主体选材：[`archive/v2.0/specs/01_memory_and_ownership.md`](../../archive/v2.0/specs/01_memory_and_ownership.md) §5.2（双轨 Arena 对比表、借用兼容、容器三级扩容）与 [`archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md`](../../archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md) §4.4（形式化条款）——均已归档冻结、只读；凡与现行裁定冲突处（句柄池、`E0215` 移动条款、三档传参 ABI）**一律不搬运**，改写处加脚注"原设计 / 改写理由"。
> **回归前置条件**：① [`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) 页首三阶段验证通过（Arena 作为四类复合根宿主之一含于其场景推演）；② core/03 §1.3 视图元素容器解禁联动复审（至少 `*in(local)` 轨道落地后加回，须同步修订 core/03）；③ 本卷附录 🔬 清单逐项拍板。在此之前本卷仅为评审与推演对象。
> **MVP 边界衔接**：MVP 无 Arena（core/03 §1.3 明文 deferred；视图元素容器随之禁止构造，`E0203`）；本卷与 MVP 不一致处以 MVP 裁定为准重写。
> **命名纪律**：命名统一提案（[`../../../plan/naming_unification_proposal.md`](../../../plan/naming_unification_proposal.md)）未拍板，本卷沿用现行符号（`*T` / `^T` / `*in(local) T` / `*in(arena) T` / `BumpArena`），不抢先换记号。

---

## 0. 全卷裁定总览（L0）

> **本节验证状态**：誊写自 core/00 §1 域表 Arena 行与 §2.2 Arena 条款（已落锤，无需再推演）；待评审复核与 next/03 §3.2 逐条对齐。

1. **Arena 是死亡确定性谱系最左端"词法确定性"档**（core/00 §1 裁决要点 2）：栈 / `*T` / Arena 同属词法确定性——死亡触发点编译期可知（帧返回或域复位点），活性追踪为编译期注入清理链，**逐对象零计数**（无 `root_rc`、无逐对象标记位、无位图）。
2. **双轨正交**：轨道 1 `*in(local) T`（隐式帧级，`save_mark`/`restore` 全自动织入，签名零参数污染）与轨道 2 `*in(arena) T`（显式 `BumpArena`，词法作用域或 `reset()` 触发域复位）共享同一套域复位语义与元数据结构，区别仅在分配者身份与死亡触发的词法位置（§1）。
3. **域复位 = 三步严格析构序**（next/03 §3.2 第 3 条，逐字保留）：① 摘除 GC 复合根并 `gc_trace_head = NULL` → ② 逆序执行 `cleanup_head` → ③ 回拨 `bump_ptr` 或释放底层块（§2）。
4. **域私有 `!Send`**（core/00 §7.1，2026-10-22 落锤）：`BumpArena`、`*in(local) T`、`*in(arena) T` 一律不得跨线程（§6）。
5. **Origin 规则按旧卷 §5.2 加回**（core/03 附录 A 衔接承诺）：`{LocalFrame}` / `{arena}` 根、跨区域写入先序律、活跃期冻结 `reset()`（§4）。
6. **视图元素容器解禁**（core/03 §1.3 已承诺的回归条件）：元素为视图 → 容器整体传染为视图 + Origin 并集传播（§4.4）。
7. **与托管堆的衔接**：arena 内 `GcTrace` 对象/容器经 `gc_trace_head` 追踪链保活；`BumpArena` 自身经内嵌 `JnGcCompositeRoot` 链入当前域（§7）。

**本卷与旧卷 §5.2 的实质性差异**（仅两处，均为继承既有裁定而非新设计）：

| # | 旧设计（archive v2.0） | 本卷 | 理由 |
| :---: | :--- | :--- | :--- |
| 1 | arena 内 `^U` 槽位走句柄池 + "词法栈/Arena/static 直接持有 `^B` 时持有全局托管句柄池根句柄" | 统一 8B 裸指针；词法根经影子帧 + 对象头 `root_rc`，arena 内槽位为零 `root_rc` 堆内边 | 用户已裁定放弃句柄/裸指针双表示（next/03 §0.1 第 2 条）[^handles] |
| 2 | `E0215` 含 GC 搬迁悬垂条款 | 不搬运（next/03 §8 已重写 `E0215`，删移动条款） | 非移动 mark-sweep 裁定 |

---

## 1. 双轨定义（L1 表面 / L0 机制）

> **本节验证状态**：誊写自旧卷 §5.2 对比表与 formal spec §4.4 第 1/2 条（机制性条款），按现行裁定剔除句柄池耦合；`local_arena` 容量数值降级为目标值。

Jenny 提供两套正交的 Arena 区域分配机制，分别承接"函数内临时大对象防爆栈"与"跨多层子函数构建阶段性树/图"两类场景：

| 维度 | **轨道 1：隐式帧栈 `*in(local) T`** | **轨道 2：显式区域 `*in(arena) T`** |
| :--- | :--- | :--- |
| 语法/分配者 | `*in(local) T{...}`；每 OS 线程预置 TLS 线性帧栈 `local_arena`（虚拟地址空间按需提交，替代 `alloca`；容量数值为目标值，待实测） | `var arena = BumpArena.new(cap)`；程序员显式创建、显式传参（`mut arena: BumpArena`），归属关系在签名上一目了然 |
| 死亡触发 | **帧返回**：编译器检测到函数体使用 `*in(local) T` 时，入口织入 `__mark = jn_local_arena_save()`，全部出口（`return` / `?` / 分支汇合）织入复位 | **域复位**：`arena` 词法作用域结束（编译器织入 `BumpArena_drop(&arena)`）或显式 `arena.reset()` |
| 析构机制 | **编译期逐绑定织入**：出口处对仍 `Alive` 且 `NeedsDrop(T)` 的绑定先织入字段析构，再 `jn_local_arena_restore(__mark)` O(1) 整帧回拨；`TrivialCopy(T)` 生成 0 条析构指令 | **运行期清理链**：`NeedsDrop(T)` 对象分配时挂入 `arena.cleanup_head`（§3.2），复位时逆序执行（§2）；`TrivialCopy(T)` 仅碰撞指针，0 节点开销 |
| 传递方式 | 100% 隐式（Thread-Local），函数签名零参数污染；子函数各自织入嵌套 `__mark_child`，返回时回拨，不破坏父帧 | 显式作为参数传递；支持跨函数向上 `return`（§4.2） |
| 循环折叠 | 循环体内 `*in(local) T` 从未赋给循环外变量时，编译器自动在迭代入口织入 `__loop_mark` 并在 `continue`/`break`/`return`/`?` 全部出边回拨（迭代级折叠） | 不适用（域寿命由词法作用域决定） |
| 逃逸封锁 | `E0209_LOCAL_ARENA_ESCAPE`：严禁 `return`、严禁赋给外层/循环外局部变量、严禁 `own` 移交外部容器、严禁跨 `.await` 挂起点 | `E0209_ARENA_PTR_ESCAPE`（跨区域写入先序律，§4.3）+ `E0202_ARENA_INVALIDATION`（活跃期冻结 `reset()`/`own arena`，§4.3） |

```jenny
// 轨道 1：隐式帧栈 —— 零参数污染，函数退出 O(1) 自动回拨
fn process_request(req: Request) -> Response ! ProcessError {
    val scratch = *in(local) ScratchTable { ... }   // 入口自动 jn_local_arena_save()
    val parsed = parse_into(scratch, req.body)?     // ? 出口同样织入回拨
    return build_response(parsed)
} // <--- 编译器在全部出口织入：NeedsDrop 绑定逐析构 → jn_local_arena_restore(__mark)

// 轨道 2：显式区域 —— 子函数分配、向上 return 给调用方
pub fn parse_expr(mut arena: BumpArena, src: str) -> *in(arena) AstNode ! ParseError {
    val node = *in(arena) AstNode { kind: 1 }       // 产物分配在显式传入的 arena 上
    return node                                     // ✅ 合法：Origin(node) = {arena}，arena 为函数形参
}
```

**双轨借用兼容（L0，誊写自旧卷 §5.2 区别 ④）**：`*in(local) T` 与 `*in(arena) T` 指针可直接零成本传给借用形参 `x: *T` 与 `mut x: *T`（借用期不调 `free`）；**静态禁止传给 `own x: *T`**（由 `E0209` 拦截）——arena 指针的唯一所有权归域，不可被个体接管。

---

## 2. 域复位语义与三步析构序（L0）

> **本节验证状态**：三步序逐字誊写自 next/03 §3.2 第 3 条（已落锤）；两轨道的触发点差异为本节首次并置陈述（无新语义）。

**域复位（Domain Reset）**是 Arena 域唯一的死亡触发：轨道 1 在帧返回点、轨道 2 在 `BumpArena` 词法作用域出口或 `reset()` 调用点触发。两轨道共享同一套复位语义，仅第 ③ 步的底层层级不同（整帧回拨 vs 块回拨/释放）。

**三步严格析构序**（next/03 §3.2 第 3 条，逐字保留；轨道 1 的第 ② 步由编译期逐绑定织入等价承接，无运行期链）：

1. **先摘 GC 根**：从当前域 `composite_roots` 双链表摘除 `arena` 内嵌的 `JnGcCompositeRoot`（经 `prev/next` O(1) 独立摘除，任意顺序摘除语义见 next/03 §3.2），并置 `arena.gc_trace_head = NULL`——O(1) 切断 GC 扫描入口；此刻起 arena 内的 `^U` 槽位不再保活，孤立子节点**留待下次 GC 回收**（正确性兜底永远由影子帧 + GC 追踪承担，next/03 §2.2 第 5 条），**复位不做逐对象 `HEAP_UNIQUE` 级联遍历**。
2. **逆序执行 `cleanup_head`**：沿清理链逆序（LIFO，与分配序相反）执行各节点 `drop_fn`——释放已 Spill 至全局堆的容器缓冲区、`String` RC 母串、`*U` 独占子对象等域外资源。执行期间置 `in_finalizer` 守卫（next/03 §6.1 终结期禁重入双防线之运行期半），**绝不触发 GC**；节点 `drop_fn` 的静态约束与 `E0213` 同源（禁宿主阻塞与 `AllocGC` 副作用的 `drop` 驻留 Arena，core/02/旧卷 `E0213` 条款覆盖 Arena 域）。
3. **回拨 bump 游标**：轨道 1 执行 `jn_local_arena_restore(__mark)` 整帧回拨；轨道 2 将 `bump_ptr` 回拨至域起始（`reset()`）或向 OS 释放底层块（`BumpArena_drop`）。O(1)，无逐对象访问。

**次序论证（誊写自旧卷 §5.2 / next/03 §3.2）**：必须先摘根再析构——若先跑 `cleanup_head` 再摘根，清理期间若有 GC 发生会经 `gc_trace_head` 追踪到正在析构的半销毁对象；先摘根则清理期对象对 GC 已不可见，其内存随第 ③ 步整块回收，无需 GC 介入。此论证与 next/03 §3.3 异步帧"根摘除与帧析构同点"（S3-GAP-8 消除）同构。

**提前 `drop` 幂等摘除（零 Double-Free，誊写自旧卷 §5.2）**：容器在 arena 销毁前被显式 `v.drop()` 时，先对 `[0..len)` 活跃元素执行元素析构（当 `NeedsDrop(T)`），再于 `is_spilled == true` 时 `free(cleanup_node->heap_data_ptr)` 并将清理节点**置空失活**；域复位遍历 `cleanup_head` 时跳过已失活节点，保证精确一次释放。

---

## 3. 域级元数据与逐对象零计数定位（L0 布局）

> **本节验证状态**：`BumpArena` 字段集誊写自 next/03 §3.2 第 3 条 + 旧卷 §5.2（`bump_ptr`/`bump_limit`/`cleanup_head`/`gc_trace_head`/内嵌复合根）；`JnArenaCleanupNode` 布局誊写自旧卷 §5.2（24B、域内碰撞分配、地址恒定）；底层块管理细节 🔬。

### 3.1 `BumpArena` 数据结构

```c
typedef struct JnArenaCleanupNode {
    struct JnArenaCleanupNode* prev;          /* 清理链前驱（LIFO） */
    void (*drop_fn)(void* heap_data_ptr);     /* 元素/缓冲区析构函数 */
    void* heap_data_ptr;                      /* 已 Spill 的全局堆缓冲区（或域外资源句柄） */
} JnArenaCleanupNode;                         /* 24B，域内碰撞分配，地址恒定 */

typedef struct JnArenaGcTraceNode {
    void*                     var_addr;       /* 域内 GcTrace 容器/对象地址 */
    JnGcTraceFn               trace_fn;       /* 编译器生成的穿透追踪函数（next/03 §7） */
    struct JnArenaGcTraceNode* next;          /* 追踪链后继（挂入 arena.gc_trace_head） */
} JnArenaGcTraceNode;                         /* 域内碰撞分配，零堆分配 */

typedef struct BumpArena {
    uint8_t*             bump_ptr;            /* 碰撞分配游标 */
    uint8_t*             bump_limit;          /* 当前块上限 */
    JnArenaCleanupNode*  cleanup_head;        /* 清理链头（域外资源析构） */
    JnArenaGcTraceNode*  gc_trace_head;       /* GC 追踪链头（与 cleanup_head 物理分离、正交解耦） */
    JnGcCompositeRoot    __gc_root;           /* 内嵌复合根节点：var_addr = &self，trace_fn 穿透 gc_trace_head */
    /* ... 底层块链表（🔬 细节见附录第 6 条） ... */
} BumpArena;
```

设计要点（誊写自旧卷 §5.2，与现行表示对齐）：

- **清理节点地址恒定**：`JnArenaCleanupNode` 在所属 arena 固定块内碰撞分配，**绝不内嵌在会被 `realloc` 搬迁的堆数据块头部，也绝不指向栈上可能移动的 `Vec` 变量地址**——节点地址终身稳定，摘除/失活操作无需回写外部指针。
- **双链正交解耦**：`cleanup_head`（非平凡析构：`UniqueMove` 元素、`String`、已 Spill 缓冲区）与 `gc_trace_head`（`GcTrace` 对象/容器的 GC 追踪）物理分离——纯标量 `Vec<i64>` 未 Spill 时 0 清理节点；纯弱容器（`Vec<weak ^U>`，$\neg\text{GcTrace}$）0 追踪节点。
- **轨道 1 无 `BumpArena` 实例**：`local_arena` 是 TLS 裸帧栈（仅需线程级 `bump_ptr`/`bump_limit` 与 `__mark` 水位），析构义务由编译期逐绑定织入承担（§1 对比表），不实例化运行期链。

### 3.2 逐对象零计数：死亡确定性谱系定位

Arena 域在 core/00 §1"死亡确定性谱系"中居**最左端词法确定性档**（与栈、`*T` 同档）：

- **无逐对象元数据**：arena 内对象无对象头、无 `root_rc`、无逐对象标记位——单个对象的"活性"概念不存在，存活单元是整个域；
- **死亡触发编译期可知**：帧返回点 / 词法作用域出口 / `reset()` 调用点均为静态可定位的程序点，复位成本与存活对象数无关（目标值 O(1)，待实测）；
- **活性追踪 = 编译期注入清理链**：编译器在分配点按 `TrivialCopy` / `NeedsDrop` / `GcTrace` 三分静态决定是否挂链、挂哪条链——运行期不做任何活性判定；
- **代价与边界**：词法确定性的代价是**批量死亡**——域内对象无法单独提前释放（除显式 `v.drop()` 幂等摘除协议，§2），内存峰值 = 域存活期累计分配量。长生命周期且反复扩容的容器不适用本域（应落入全局堆 `Vec` 旧缓冲即时 `free` 的轨道，旧卷四级分配准则第 4 级语义保留）。

---

## 4. Origin 规则与视图元素容器解禁（L0）

> **本节验证状态**：`{arena}` 根与先序律按 core/03 附录 A 衔接承诺自旧卷 §5.2 加回（已落锤方向，条文为本卷首次落地）；视图元素容器解禁为 core/03 §1.3 已承诺的回归规则落地；与 core/00 §4.1 Arena 行视图 ❌ 格的精确边界 🔬（附录第 3 条）。

### 4.1 溯源根

$$\text{Origin}(\texttt{*in(local) } T\{...\}) = \{\texttt{LocalFrame}\} \qquad \text{Origin}(\texttt{*in(arena) } T\{...\}) = \{\texttt{arena}\}$$

- `{LocalFrame}` 绑定当前函数帧：允许按只读/可变借用传给子函数（子函数嵌套 `__mark_child` 自管回拨），但受 `E0209_LOCAL_ARENA_ESCAPE` 全部禁令约束（§1）；
- `{arena}` 绑定显式变量或形参 `arena`：享有与变量等同的溯源地位，是 `*in(arena) T` 区别于 `*in(local) T` 的核心能力——**可向上 `return`**。

### 4.2 向上返回与形参-实参代换

签名 `fn parse(mut a: BumpArena, src: str) -> *in(a) AstNode` 声明返回指针溯源至形参 `a`；调用点 `val n = parse(mut my_arena, src)?` 自动完成代换 $\text{Origin}(n) = \{\texttt{my\_arena}\}$（誊写自 formal spec §4.4 第 2 条）。返回类型中的 `*in(a)` 标注是签名级契约的一部分，调用方仅凭 `.jni` 签名即可静态溯源——与 core/03 §3.3 返回视图分层规则同构（arena 形参视同"恰一个视图源参数"的直通位）。

### 4.3 跨区域写入先序律与活跃期冻结

**先序律（`E0209_ARENA_PTR_ESCAPE`，誊写自旧卷 §5.2 / formal spec §4.4）**：将 $\text{Origin} = \{b\}$ 的指针写入 $\text{Origin} = \{a\}$ 的对象字段，合法当且仅当：

$$a \equiv b \;\lor\; b \prec_{\text{decl}} a \quad(\text{$b$ 为严格先于 $a$ 声明的局部 \texttt{BumpArena}})$$

论证：局部变量按 LIFO 析构，$b \prec_{\text{decl}} a$ 保证 $a$ 先于 $b$ 复位，故 $a$ 域对象持有的 $b$ 域指针在 $a$ 存活期内绝不悬垂。同级后声明兄弟 Arena、不同 Arena 形参互写、或伪装转为 `own *T` 一律报 `E0209_ARENA_PTR_ESCAPE`。

**活跃期冻结（`E0202_ARENA_INVALIDATION`，誊写自旧卷 §5.2）**：当指针 $p$（$\text{Origin}(p) = \{\texttt{arena}\}$）处于活跃区间 $\text{Live}(p)$ 时，静态冻结 `arena.reset()` 与 `own arena`——与 core/03 §3.2 视图源冻结公理同构（`{arena}` 根进入冻结名单，活跃区间基线 = 词法作用域）。

### 4.4 视图元素容器解禁（core/03 §1.3 回归条件落地）

core/03 §1.3 裁定：MVP 禁止构造视图元素容器（`Vec<str>`、`Vec<[]T>` 报 `E0203`），**回归条件 = Arena（至少 `*in(local)` 轨道）落地后，按"元素为视图 → 容器整体传染为视图 + Origin 并集传播"规则加回**。本卷落地该规则：

1. **整体传染**：元素类型满足 $\text{IsView}$ 的容器（`Vec<str>`、`Vec<[]T>` 及嵌套形态），其底层缓冲经 Arena 轨道承载时，**容器整体判定为视图**——继承全部视图封锁公理（禁堆驻留 `E0203`、活跃期源冻结 `E0202`、返回分层 `E0207`，core/03 §3）；
2. **Origin 并集传播**：$\text{Origin}(\text{容器}) = \{\texttt{arena}\} \cup \bigcup_i \text{Origin}(\text{元素}_i\text{ 的视图数据})$——元素视图的数据源（如被 `split` 的母串 `s`）与承载缓冲的 arena 根一并进入冻结名单；容器活跃期内 `arena.reset()` 与母串修改同被冻结；
3. **典型场景**：`split` 类 API 自 MVP 的"返回拥有型元素 `Vec<String>`"（R1 通道）升级为 `fn split(mut a: BumpArena, s: str) -> Vec<str>`——元素零拷贝投影母串，缓冲零堆分配，随域复位批量死亡。

**边界 🔬（附录第 3 条）**：core/00 §4.1 引用矩阵 Arena 行"视图 ❌"格的字面含义是"非视图 arena 对象的字段不得持有视图"（`E0203` 禁堆驻留的直接投影）；本条的解禁形态是"容器整体传染为视图"（容器自身成为视图、不再是非视图宿主）。两者是否需要在矩阵中分列标注，留待评审裁定，本卷不改写 core/00。

---

## 5. 引用规则（core/00 §4.1 Arena 行展开）（L0）

> **本节验证状态**：矩阵行誊写自 core/00 §4.1（已落锤）；逐列展开的理由陈述为本卷首次书写，均直接引用既有条款，无新语义；反向持有关系（谁可持有 arena 指针）🔬。

core/00 §4.1 引用矩阵 Arena 行（引用者 = Arena 对象字段）逐列展开：

| 被引用者 | 裁定 | 机制与理由 |
| :--- | :-: | :--- |
| 栈值 `T`（内联字段） | ✅ | 值内联于域内存，随域复位批量死亡；`NeedsDrop(T)` 字段经 `cleanup_head` 节点析构（§3.1） |
| `*U` | ✅ | 原生对象图随域复位经 `cleanup_head` 逆序级联释放（core/02 §3.3 位置级立法在域内字段同等适用）；`E0213` 禁阻塞/`AllocGC` 析构驻留 |
| `String` / `Vec` | ✅ | `String` 元素/字段经 `cleanup_head` 执行 `jn_str_release`；容器按 §7.2 三级扩容协议管理 |
| 视图 | ❌ | `E0203` 禁堆驻留的直接投影（视图生命周期须严格小于源，而域复位点晚于词法冻结可判定的区间）；**例外**为 §4.4 容器整体传染形态（边界 🔬） |
| `^U`（vNext） | ✅ | `gc_trace_head` 追踪链：槽位存零 `root_rc` 8B 裸指针（堆内边语义，next/03 §4.2 写屏障维护 `HEAP_STATE`），由 `BumpArena.__gc_root` 经 `trace_fn` 穿透保活（§7.1） |
| `Handle<T>`（vNext） | ✅ | 8B `{idx, gen}` 纯值（`TrivialCopy`），拷贝入域无所有权义务；**借阅计数通道与域复位的交互 🔬**（附录第 4 条） |

**铁律承接**（core/00 §4.1 铁律在 Arena 域的投影）：

1. **视图不拥有**：arena 对象字段持视图 ❌（见上表）；视图数据经 §4.4 容器整体传染形态进入 arena 是唯一通道；
2. **跨域所有权不转移**：`own` 移交只发生在同一表示内部——`*in(arena) T` 指针**无 `own` 形态**（域是唯一所有者，个体不可接管，`E0209`）；arena 对象迁入其他域必须显式构造（新分配 + 逐字段拷贝，跨域迁移 API 本身为 core/00 附录 B 第 1 条 🔬，归 06 卷）；
3. **`E0216` 显式存储公理**：`*in(local) T` / `*in(arena) T` 仅可作为原生线性指针传给**非消费借用形参** `x: *T` / `mut x: *T`（§1 借用兼容），严禁隐式脱壳传给 `: T` 值形参。

**反向持有关系 🔬（附录第 5 条）**："谁可持有 `*in(arena) T` 指针"在现行矩阵中无独立列——栈绑定持有 ✅（Origin 冻结约束下天然合法，§4.3）；`^T` 对象字段 / 错误载荷持有 arena 指针的合法性未在现行裁定中明文（预判 ❌：托管对象寿命由 GC 决定，可能晚于域复位；错误载荷冒泡后悬垂——同矩阵视图列的论证结构），留待评审裁定。

---

## 6. 线程亲和：域私有 `!Send`（L0）

> **本节验证状态**：誊写自 core/00 §7.1（2026-10-22 落锤）；纤程迁移交互细节 🔬。

- **落锤条款（core/00 §7.1）**：托管堆域（`JnGcHeapDomain`）、`Handle` 池、**Arena 均 `!Send`**——计数非原子、池/域绑定线程；域内对象、句柄、`BorrowGuard` 一律不得跨线程。
- **轨道 1 天然 `!Send`**：`local_arena` 是 OS 线程 TLS，`*in(local) T` 指针跨线程发送即跨域 UAF，编译器按 `!Send` 拦截（`E0704` 同族）；`E0209` 禁跨 `.await` 条款同时封死了"纤程迁移后旧线程 TLS 帧栈指针残留"的通道。
- **轨道 2 `!Send`**：`BumpArena` 为栈绑定值（`UniqueMove`），其 `!Send` 由结构归纳得出（内含域私有元数据）；`*in(arena) T` 指针 `!Send`。
- **纤程迁移交互 🔬（附录第 7 条）**：显式 `mut arena: BumpArena` 借用跨 `.await` 挂起点时，纤程可能在另一 OS 线程恢复（`StrandSerial` 域内迁移受 next/02 约束）——借用本身绑定的线程亲和与 `E0706` 族条款的精确覆盖关系，留待评审。

---

## 7. 与托管堆的衔接（L0）

> **本节验证状态**：誊写自 next/03 §3.2 第 3 条 + 旧卷 §5.2 容器三级扩容协议（机制保留，按统一 8B 裸指针表示改写）；Spill 触发细节 🔬。

### 7.1 arena 内 `GcTrace` 对象的追踪链

- **登记**：arena 内分配 `GcTrace(T)` 对象/容器（如含 `^U` 字段的 `*in(arena) Node`、`Vec<^Widget>`）时，在 arena 内碰撞分配 `JnArenaGcTraceNode` 挂入 `arena.gc_trace_head`（零堆分配）；**`BumpArena` 自身经内嵌 `JnGcCompositeRoot`（`__gc_root`）链入当前域 `composite_roots`**——首次挂载时注册一次，其 `trace_fn` 穿透 `gc_trace_head` 全链。
- **堆内边语义**：arena 内 `^U` 槽位统一存**零 `root_rc` 的 8B 裸指针**（与 next/03 §3.2 复合根公理一致）；写入经 `jn_gc_write_barrier` 维护 `HEAP_STATE` 单调入度（next/03 §4.2），销毁时不逐元素 `release`。
- **复位切断**：域复位第 ① 步摘除 `__gc_root` 并置 `gc_trace_head = NULL`（§2），此后域内 `^U` 槽位不再保活；孤立子节点留待下次 GC 回收——**按 arena O(1) 批量回拨设计，回拨时不做逐元素 `HEAP_UNIQUE` 级联遍历**（誊写自旧卷 §5.2；该豁免的完备性论证 🔬，附录第 1 条）。
- **跨堆环破除**：`^A -> *in(arena) B -> ^A` 环的追踪与 `^A -> *B -> ^A` 同构（next/03 §7 规则 2：`*in(arena)` 节点经显式工作栈 `MarkStack` 穿透，严禁 C 栈递归）；域复位后残留的环由 GC mark-sweep 正常回收。

### 7.2 arena 变长容器三级扩容与 Spill 降级协议

誊写自旧卷 §5.2（`Vec` / `HashMap` / `StringBuf` 经 `*in(local)` / `*in(arena)` 创建或内嵌于 arena 结构体时，底层 `RawBuf` 绑定该 arena 上下文）：

1. **初始同源分配**：容器头与初始 `RawBuf` 在所属 arena 内碰撞分配（`is_spilled = false`），0 全局堆 `malloc`；元素级清理/追踪挂钩按 §3.1 双链静态选择（`UniqueMove`/`String` 元素 → `cleanup_head`；`GcTrace` 元素 → `gc_trace_head`；纯标量未 Spill → 无节点）；
2. **尾端原地零拷贝扩容**：`push` 触发扩容且 `is_spilled == false` 时，若 `buf.ptr + old_bytes == arena.bump_ptr`（恰居域尾）且剩余空间充足，直接后推 `bump_ptr`——0 拷贝、0 旧块浪费、0 全局 `malloc`（命中率数字为目标值，待实测）；
3. **受阻/满载 Spill 降级**：尾端被后续分配堵住或容量不足时，`RawBuf` 立即降级至全局独占堆（防域内反复分配留下无法释放的僵尸死区、撑爆固定 arena）：首次降级在 arena 内分配地址恒定的 `JnArenaCleanupNode` 挂入 `cleanup_head`（§3.1），后续扩容走全局堆 `realloc` 语义；域复位第 ② 步 `free(heap_data_ptr)`；
4. **提前 `drop` 幂等摘除**：见 §2。

### 7.3 `in_finalizer` 守卫

域复位第 ② 步全程处于当前域 `in_finalizer` 守卫内（next/03 §6.1），清理节点的 `drop_fn` 绝不触发 GC 收集；与 `E0213` 编译期半（禁阻塞/`AllocGC` 析构驻留 Arena）构成双防线。

---

## 8. 静态防线汇总（L0）

| 编号 | 规则 | 机制 | 出处 |
| :---: | :--- | :--- | :--- |
| 1 | `E0209_LOCAL_ARENA_ESCAPE` | 禁 `return` / 禁赋外层·循环外变量 / 禁 `own` 移交外部容器 / 禁跨 `.await` | 旧卷 §5.2（誊写） |
| 2 | `E0209_ARENA_PTR_ESCAPE` | 跨区域写入先序律 $a \equiv b \lor b \prec_{\text{decl}} a$；禁伪装 `own *T` | 旧卷 §5.2 → core/03 附录 A 衔接承诺 |
| 3 | `E0202_ARENA_INVALIDATION` | `Live(p)` 内冻结 `arena.reset()` / `own arena` | 旧卷 §5.2（誊写，与 core/03 §3.2 同构） |
| 4 | `E0203`（arena 投影） | 非视图 arena 对象字段禁持视图；视图元素容器仅经整体传染形态（§4.4） | core/03 §1.3 + core/00 §4.1 |
| 5 | `E0213`（arena 投影） | 禁阻塞/`AllocGC` 副作用 `drop` 驻留 Arena | 旧卷 §5.2 / core/02 |
| 6 | `E0216` | arena 指针仅可传借用形参 `x: *T` / `mut x: *T`，禁脱壳传值形参 | 旧卷 §5.2（誊写） |
| 7 | 域私有 `!Send`（`E0704` 同族） | arena 指针、`BumpArena`、`*in(local) T` 禁跨线程 | core/00 §7.1（2026-10-22 落锤） |

---

## 附录：待拍板清单（🔬 汇总）

> 全部条目指回 [`mvp/specs/core/00_memory_model.md`](../../mvp/specs/core/00_memory_model.md) 附录 B **第 3 条**（Arena 卷缺位：本卷落地后 core/00 §1/§4.1 的 Arena 行需复核）；条目 4 同时联动**第 8 条**（Handle 裁定点）；条目 5 联动**第 1 条**（跨域迁移通道，归 06 卷）。本卷不拍板其中任何一项。

| # | 位置 | 待拍板项 |
| :---: | :--- | :--- |
| 1 | §7.1 | **逐对象计数豁免的完备性论证**：域复位跳过逐元素 `HEAP_UNIQUE` 级联遍历、孤立子节点留待下次 GC 的完备性——须论证"摘根后域内 `^U` 槽位不再被任何存活路径读取"（含 `weak ^U` 升级窗口、复位与并发读竞态在 `!Send` 域私有前提下是否整类消除），指向 core/00 附录 B 第 3 条 |
| 2 | §4.4 | **视图元素容器与运行期借阅通道的交互**：整体传染为视图的容器能否作为 `rcheck`/`BorrowGuard` 的借阅对象（视图谓词与运行期借阅首等值的叠加形态规范未写死），指向 core/00 附录 B 第 3/8 条 |
| 3 | §4.4 / §5 | **矩阵"视图 ❌"格与 §4.4 解禁的表述边界**：core/00 §4.1 Arena 行是否需分列"非视图 arena 对象字段 ❌ / 整体传染容器 ✅"两态，指向 core/00 附录 B 第 3 条 |
| 4 | §5 | **`Handle<T>` 字段入域与借阅计数通道的交互**：域复位是否须强制核查域内 `Handle` 的未决借阅（`get()`/`get_mut()` 借出的 guard 存活期跨过复位点时的处置：静态冻结 vs 运行期 panic），规范未写死，指向 core/00 附录 B 第 3/8 条 |
| 5 | §5 | **反向持有关系**：`^T` 对象字段、错误载荷持有 `*in(arena) T` 指针的合法性（预判 ❌，需明文）；与跨域迁移 API（core/00 附录 B 第 1 条，06 卷）的接口形态，指向 core/00 附录 B 第 3 条 |
| 6 | §3.1 | **`BumpArena` 底层块管理细节**：块链表增长策略、固定容量 vs 可增长、`BumpArena.new(cap)` 容量语义与 OOM 处置（旧卷仅述"固定大小的 Arena"与 Spill 协议，未写死块管理），指向 core/00 附录 B 第 3 条 |
| 7 | §6 | **显式 arena 借用跨 `.await` 的纤程迁移处置**：`mut arena: BumpArena` 借用随纤程在 `StrandSerial` 域内迁移时与 `E0706` 族条款的覆盖关系，指向 core/00 附录 B 第 3 条 |
| 8 | §1 | **`local_arena` 容量与提交策略数值**（虚拟预留大小、按需提交粒度、溢出处置），旧卷数值（如 64MB）降级为目标值，待实测裁定，指向 core/00 附录 B 第 3 条 |
| 9 | §7.2 | **Spill 触发判定的精确形态**：`buf.ptr + old_bytes == arena.bump_ptr` 判定在多容器交错分配下的误 Spill 率与 `is_spilled` 不可回迁性（降级为粘性态是否最优），待原型实测，指向 core/00 附录 B 第 3 条 |

---

[^handles]: **原设计**：旧卷 §5.2 表述"词法栈/Arena/`static` 直接持有 `^B` 时持有全局托管句柄池中的引用计数根句柄"。**改写理由**：用户已裁定放弃句柄/裸指针双表示（next/03 §0.1 第 2 条），统一为 8B 裸指针 + 影子帧根枚举 + 对象头 `root_rc`；本卷凡涉 `^U` 槽位一律按 next/03 现行表示陈述。
