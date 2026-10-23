# Jenny vNext 规范 · 04：Arena（`arena T`：单所有者 + 批量借阅域）

> **层级**：vNext 候选（deferred 特性回归时的目标文本），节内标注 L0（公理）/ L1（表面）/ L2（性能目标）。**MVP 准出前编译器不实现本卷任何特性。本卷是评审与纸面推演对象，不是实现依据。**
> **验证状态**：**全卷草案**——性质为固化已有机制为专卷（非新设计）。**2026-10-23 第一轮按借阅模型重建模、第二轮概念收敛拆分**：local 轨从 Arena 概念彻底移除、蒸发为零新类型构造器（迁至 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)）；显式 arena 记号定为 `arena T`（关键字轨）；`arena T` 归 `IsView` 家族——见 §0.1。保留机制（三步析构序、域级元数据布局、`!Send`、托管堆衔接）未动。L2 性能数字一律为**目标值（待实测）**；每章附本节验证状态行。
> **机制权威出处**：
> - 重建模裁定：2026-10-23 用户拍板两轮八条（§0.1）；
> - 主出处（保留机制）：[`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) §3.2 第 3 条（`BumpArena` 复合根宿主、`gc_trace_head` 追踪链、三步严格析构序）；
> - 内存模型定位：[`mvp/specs/core/00_memory_model.md`](../../mvp/specs/core/00_memory_model.md) §1 域表 Arena 行、§2.2 析构两阶段、§4.1 引用矩阵、§7.1 域亲和落锤（2026-10-22）；
> - 视图与借阅公理：[`mvp/specs/core/03_views_and_origin.md`](../../mvp/specs/core/03_views_and_origin.md) §1.3（视图元素容器回归条件）、§3（五条静态封锁公理）；**`E0203` 精化与附录 A 的对端条文由 core/03 同步修订承载（主线任务），本卷引用处一律按 2026-10-23 新措辞书写**；
> - 变异密集场景的去向：[`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md)（`Handle` 池与运行期借阅）；
> - 栈动态分配（原 local 轨）：[`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)。
> **旧卷出处映射**（只读证据存档；与现行裁定冲突处不搬运，改写处加脚注）：
> - [`archive/v2.0/specs/01_memory_and_ownership.md`](../../archive/v2.0/specs/01_memory_and_ownership.md) §5.2 与 [`archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md`](../../archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md) §4.4——其"双轨"中的轨道 1（`*in(local) T`）已随 2026-10-23 第二轮裁定蒸发（§0.1 第 6 条），"存储适配版 `*T`、禁 `own`"的混血建模已被第一轮裁定否弃，旧卷 §5.2 仅作机制史证。
> **回归前置条件**：① [`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) 页首三阶段验证通过；② core/03 §1.3 视图元素容器解禁联动复审（须同步修订 core/03，主线任务）；③ 本卷附录 🔬 清单逐项拍板（含记号更名的命名提案批量追认）。在此之前本卷仅为评审与推演对象。
> **MVP 边界衔接**：MVP 无 Arena（core/03 §1.3 明文 deferred）；本卷与 MVP 不一致处以 MVP 裁定为准。
> **命名纪律**：记号 `arena T` 为命名统一提案（[`../../../plan/naming_unification_proposal.md`](../../../plan/naming_unification_proposal.md)）P1 关键字轨的**局部先行落地**（用户拍板理由：`*` 前缀在借阅模型下主动误导——arena 引用非所有权指针），🔬 **待命名提案批量拍板追认**；旧记号 `*in(arena) T` 废止[^notation]；库类型名 `BumpArena` 不动。

---

## 0. 全卷裁定总览（L0）

> **本节验证状态**：§0.1 为 2026-10-23 两轮用户拍板原文固化；§0.2/§0.3 誊写既有出处；待评审复核与 next/03 §3.2 逐条对齐。

### 0.1 2026-10-23 用户拍板裁定（两轮，全卷冻结依据）

**第一轮：借阅模型重建模（五条）**

1. **显式 arena = 单所有者 + 批量借阅域**：`arena` 绑定是域内存的**唯一所有者**；每个对象指针是**对 arena 内存的一次借阅**（`Origin = {arena}`），归借阅纪律管辖。对象无个体析构权与个体所有权，死亡 = 域复位批量析构。**删除旧卷"存储适配版 `*T`、禁 `own`"的混血建模**——arena 引用不是所有权指针，`own` 对其不适用是范畴事实而非禁令。（注：第一轮第 1 条同时裁定的 local 轨"栈域动态尺寸扩展"定位，经第二轮第 6 条进一步收敛为零新类型构造器，迁至 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)。）
2. **`E0203` 精化（L0 措辞修订）**：视图禁令从"存储位置禁令"改为**寿命比较禁令**——视图（含 arena 借阅引用）不得驻留于**比其 Origin 源更长寿**的位置；禁堆驻留、禁错误载荷、禁 `static`、`return` 给更长寿宿主均为其推论。**同域豁免**：`Origin = {arena}` 的引用可存入**同一 arena** 的对象（arena 内对象互指 = AST/IR 图，合法）；跨域存储仍禁。
3. **变异别名裁定（(a)+(c) 组合，否掉内部可变性）**：arena 引用遵循**普通借阅纪律**——默认只读共享、`mut` 借阅独占（与其他活跃借阅词法互斥）；"构造期可变、建成冻结只读"的 build-once-read-many 形态是普通借阅纪律的自然结果，**不设专门相位规则**；**变异密集的实体存储场景导向 [`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md) 的 `Handle` 池**；arena 定位于不可变/少变图结构（AST / IR）。
4. **跨区域写入先序律（`b ≺_decl a`）降级为推论**："源必须比引用者长寿"在局部 `BumpArena` 上的静态可判形态就是声明序（LIFO 销毁 ⟹ 先声明者后死），由寿命比较禁令自动推出（§4.5），不再单独立法。
5. **`reset()` / 域销毁需独占访问**：由冻结公理导出——存在活跃借阅时 `arena` 冻结，`reset()` 需 `mut arena` 独占访问，冲突静态拒绝；旧 `E0202_ARENA_INVALIDATION` 降级为推论（§4.5）。

**第二轮：概念收敛（三条）**

6. **local arena 从 Arena 概念中彻底移除，蒸发为零新类型构造器**：不再有 `*in(local) T` 类型构造器——栈上单对象本来有 `var`，local arena 唯一新增能力是运行期尺寸分配，其天然形态是切片视图；方案 = intrinsic API `stack.alloc<T>(n: i64) -> []T`（🔬 定名与命名空间），返回 `Origin = {LocalFrame}` 的栈视图，逃逸禁令由 core/03 既有公理全覆盖。全部内容迁至 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)；**本卷自此为纯显式 arena 单域专卷**。
7. **显式 arena 记号定为 `arena T`（关键字轨）**：命名提案 P1 的局部先行落地，🔬 待批量拍板追认；`*in(arena) T` 记号废止[^notation]。
8. **`arena T` 归 `IsView` 家族**：8B 指针；Origin 根 = arena 绑定；**默认只读共享、可拷贝**（`SharedValue` 式拷贝语义，拷贝不增减任何计数）；`mut` 借阅走普通独占纪律（core/02 σ 自动机零扩展）。

### 0.2 保留不动的已核验机制（重建模与概念收敛均不触及）

- **三步严格析构序**（next/03 §3.2 第 3 条，逐字保留）：① 摘除 GC 复合根并 `gc_trace_head = NULL` → ② 逆序执行 `cleanup_head` → ③ 回拨 `bump_ptr` 或释放底层块（§2）；
- **域级元数据 C 布局**（`BumpArena` / `JnArenaCleanupNode` / `JnArenaGcTraceNode`，§3）；
- **域私有 `!Send`**（core/00 §7.1，2026-10-22 落锤，§6）；
- **与托管堆的衔接**（`gc_trace_head` 追踪链 + 内嵌 `JnGcCompositeRoot` 链入当前域，§7）；
- **死亡确定性谱系定位**：Arena 居最左端"词法确定性"档（core/00 §1 裁决要点 2），逐对象零计数（§3.2）。

### 0.3 降级为推论的规则一览（不再单独立法）

| 旧独立规则 | 重建模后地位 | 推出它的公理 |
| :--- | :--- | :--- |
| `E0209_ARENA_PTR_ESCAPE`（先序律 `b ≺_decl a`） | **推论** | `E0203` 寿命比较禁令 + 局部变量 LIFO 析构序（§4.5） |
| `E0202_ARENA_INVALIDATION`（活跃期冻结 `reset()`/`own arena`） | **推论** | core/03 §3.2 冻结公理 + `reset()` 的 `mut self` 独占访问要求（§4.5） |
| "禁 `own` arena 指针" | **范畴事实** | arena 引用是借阅而非所有权指针（§0.1 第 1/8 条），`own` 不适用 |
| ~~`E0209_LOCAL_ARENA_ESCAPE`~~（local 轨禁 return / 禁赋外层 / 禁跨 `.await`） | **随 local 轨蒸发迁出** | 2026-10-23 第二轮第 6 条：local 轨迁至 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)；逃逸禁令在该卷同样为视图公理推论（`E0207`/`E0203`），不单独立法 |

### 0.4 与旧卷 §5.2 的实质性差异

| # | 旧设计（archive v2.0） | 本卷（2026-10-23 两轮裁定） | 理由 |
| :---: | :--- | :--- | :--- |
| 1 | 双轨：`*in(local) T` + `*in(arena) T` | **单域专卷**：local 轨蒸发为零新类型构造器（`stack.alloc<T>(n) -> []T`，07 卷）；本卷仅余显式 arena | §0.1 第 6 条 |
| 2 | arena 指针 = "存储适配版 `*T`"所有权指针（禁 `own` 的混血） | `arena T` 引用 = **借阅**（归 `IsView` 家族），无 `own` 形态属范畴事实 | §0.1 第 1/8 条 |
| 3 | 记号 `*in(arena) T` | 记号 `arena T`（关键字轨）🔬 待命名提案批量追认 | §0.1 第 7 条：`*` 前缀在借阅模型下主动误导 |
| 4 | `E0203` 存储位置禁令 + `E0209` 双轨逃逸单独立法 | `E0203` 精化为**寿命比较禁令** + 同域豁免；逃逸规则全部为推论 | §0.1 第 2/4 条 |
| 5 | （旧卷未涉及变异别名形态） | 普通借阅纪律（只读共享 / `mut` 独占）；build-once-read-many 为自然结果；变异密集 → `Handle` 池 | §0.1 第 3 条 |
| 6 | arena 内 `^U` 槽位走句柄池 + 全局托管句柄池根句柄 | 统一 8B 裸指针；词法根经影子帧 + 对象头 `root_rc`，arena 内槽位为零 `root_rc` 堆内边 | 放弃句柄/裸指针双表示（next/03 §0.1 第 2 条）[^handles] |
| 7 | `E0215` 含 GC 搬迁悬垂条款 | 不搬运（next/03 §8 已重写，删移动条款） | 非移动 mark-sweep 裁定 |

---

## 1. 域定义与分配 API（L1 表面 / L0 机制）

> **本节验证状态**：定位与分配语义按 §0.1 第 1/7/8 条落地（新写）；分配 API 与签名溯源标注的具体形态 🔬（附录第 4 条）。

### 1.1 定位：单所有者 + 批量借阅域

1. **唯一所有者**：`var arena = BumpArena.new(cap)` 绑定是域内存的唯一所有者（`UniqueMove`）；域内对象**无个体所有权、无个体析构权**，死亡统一发生在域复位点（§2）；
2. **分配即借阅**：分配表达式的产物是**对 arena 内存的一次借阅引用**（类型 `arena T`，`Origin = {arena}`），归 `IsView` 家族（§0.1 第 8 条）：8B 指针、默认只读共享可拷贝、`mut` 借阅走普通独占纪律（§4.2）；
3. **批量死亡**：内存峰值 = 域存活期累计分配量；域内对象无法单独提前释放（容器缓冲区的 Spill/提前 `drop` 幂等摘除协议是仅有的域内回收通道，§2/§7.2）。长生命周期且反复扩容缩容的容器不适用本域（旧卷四级分配准则第 4 级语义保留）；
4. **显式传递**：arena 经 `mut arena: BumpArena` 形参显式传递，归属关系在签名上一目了然；分配产物可向上 `return`（§4.3）；
5. **归 `IsView` 家族的推论**：`arena T` 直接继承 core/03 全部视图公理——`E0203` 寿命比较（精化版，§4.4）、`E0207` 返回分层（§4.3）、`E0202` 冻结（§4.2）；本卷不再为其单独立法。

### 1.2 分配 API 与示例

```jenny
pub fn parse_expr(mut arena: BumpArena, src: str) -> arena(a) AstNode ! ParseError {
    val node: arena AstNode = arena.alloc(AstNode { kind: 1 })  // 分配即借阅：Origin(node) = {arena}
    return node                              // ✅ Origin = {arena}，arena 为函数形参（§4.3 直通）
}

fn compile_unit(src: str) -> i64 ! ParseError {
    var arena = BumpArena.new(4096)          // arena 绑定 = 域内存唯一所有者
    val root = parse_expr(mut arena, src)?   // 形参-实参代换：Origin(root) = {arena}
    // 构造期持 mut 借阅（独占可写）；此处建成后只留存只读借阅——build-once-read-many 为自然结果
    return count_nodes(root)
} // arena 词法作用域结束：域复位，按 §2 三步序批量析构
```

**API 形态 🔬（附录第 4 条）**：`arena.alloc(T{...})` 方法形态、签名溯源标注 `arena(a)`（旧 `*in(a)` 的对应物）均为候选写法，随记号更名一并由命名提案批量拍板追认；本卷示例按候选形态书写。

---

## 2. 域复位语义与三步析构序（L0）

> **本节验证状态**：三步序逐字誊写自 next/03 §3.2 第 3 条（已落锤，保留不动）；复位触发条件按重建模措辞改写（无机制变化）。

**域复位（Domain Reset）**是 arena 域唯一的死亡触发：`arena` 词法作用域结束（编译器织入 `BumpArena_drop(&arena)`）或显式 `arena.reset()`。

**复位前提（2026-10-23 拍板，推论）**：`reset()` / 域销毁需独占访问——存在任何活跃借阅（`Origin = {arena}` 的引用处于 `Live` 区间）时，`arena` 被冻结（core/03 §3.2），`reset()` 的 `mut self` 独占访问与活跃借阅冲突，**静态拒绝**。旧 `E0202_ARENA_INVALIDATION` 不再单独立法（§0.3）。

**三步严格析构序**（next/03 §3.2 第 3 条，逐字保留）：

1. **先摘 GC 根**：从当前域 `composite_roots` 双链表摘除 `arena` 内嵌的 `JnGcCompositeRoot`（经 `prev/next` O(1) 独立摘除，任意顺序摘除语义见 next/03 §3.2），并置 `arena.gc_trace_head = NULL`——O(1) 切断 GC 扫描入口；此刻起 arena 内的 `^U` 槽位不再保活，孤立子节点**留待下次 GC 回收**（正确性兜底永远由影子帧 + GC 追踪承担，next/03 §2.2 第 5 条），**复位不做逐对象 `HEAP_UNIQUE` 级联遍历**；
2. **逆序执行 `cleanup_head`**：沿清理链逆序（LIFO，与分配序相反）执行各节点 `drop_fn`——释放已 Spill 至全局堆的容器缓冲区、`String` RC 母串、`*U` 独占子对象等域外资源。执行期间置 `in_finalizer` 守卫（next/03 §6.1 运行期半），**绝不触发 GC**；节点 `drop_fn` 的静态约束与 `E0213` 同源（禁宿主阻塞与 `AllocGC` 副作用的 `drop` 驻留 Arena）；
3. **回拨 bump 游标**：`reset()` 将 `bump_ptr` 回拨至域起始；`BumpArena_drop` 向 OS 释放底层块。O(1)，无逐对象访问。

**次序论证（誊写保留）**：必须先摘根再析构——若先跑 `cleanup_head` 再摘根，清理期间若有 GC 发生会经 `gc_trace_head` 追踪到正在析构的半销毁对象；先摘根则清理期对象对 GC 已不可见，其内存随第 ③ 步整块回收。与 next/03 §3.3 异步帧"根摘除与帧析构同点"（S3-GAP-8 消除）同构。

**提前 `drop` 幂等摘除（零 Double-Free，誊写保留）**：容器在 arena 销毁前被显式 `v.drop()` 时，先对 `[0..len)` 活跃元素执行元素析构（当 `NeedsDrop(T)`），再于 `is_spilled == true` 时 `free(cleanup_node->heap_data_ptr)` 并将清理节点**置空失活**；域复位遍历 `cleanup_head` 时跳过已失活节点，保证精确一次释放。

---

## 3. 域级元数据与逐对象零计数定位（L0 布局）

> **本节验证状态**：C 布局誊写自 next/03 §3.2 第 3 条 + 旧卷 §5.2（保留不动）；底层块管理细节 🔬（附录第 6 条）。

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
    /* ... 底层块链表（🔬 附录第 6 条） ... */
} BumpArena;
```

设计要点（誊写保留）：

- **清理节点地址恒定**：`JnArenaCleanupNode` 在所属 arena 固定块内碰撞分配，**绝不内嵌在会被 `realloc` 搬迁的堆数据块头部，也绝不指向栈上可能移动的 `Vec` 变量地址**；
- **双链正交解耦**：`cleanup_head`（非平凡析构）与 `gc_trace_head`（`GcTrace` 追踪）物理分离——纯标量 `Vec<i64>` 未 Spill 时 0 清理节点；纯弱容器（$\neg\text{GcTrace}$）0 追踪节点；
- **TLS 帧栈（原 local 轨载体）不在本卷**：`stack.alloc` 的 `local_arena` 机制见 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)。

### 3.2 逐对象零计数：死亡确定性谱系定位

arena 域在 core/00 §1"死亡确定性谱系"中居**最左端词法确定性档**（与栈、`*T` 同档）：

- **无逐对象元数据**：域内对象无对象头、无 `root_rc`、无逐对象标记位——单个对象无"活性"概念，存活单元是整个域；
- **死亡触发编译期可知**：词法作用域出口 / `reset()` 调用点均为静态可定位的程序点，复位成本与存活对象数无关（目标值 O(1)，待实测）；
- **活性追踪 = 编译期注入清理链**：编译器在分配点按 `TrivialCopy` / `NeedsDrop` / `GcTrace` 三分静态决定是否挂链、挂哪条链——运行期不做任何活性判定；
- **借阅纪律零运行期成本**：`arena T` 归 `IsView` 家族（§0.1 第 8 条），互斥与冻结全部编译期判定（core/02 σ 自动机 + core/03 冻结公理，零状态扩展），不引入借阅计数。

---

## 4. 借阅纪律与 Origin 规则（L0）

> **本节验证状态**：§4.1–§4.5 为 2026-10-23 拍板裁定落地；§4.6 为 core/03 §1.3 已承诺回归规则的落地；对端 core/03 条文修订由主线同步推进；§4.2 的 `mut` 互斥判定边界为**头号对抗场景** 🔬（附录第 5 条）。

### 4.1 溯源根

$$\text{Origin}(\texttt{arena } T\text{ 引用}) = \{\texttt{arena}\}$$

`{arena}` 绑定显式变量或形参 `arena`，享有与变量等同的溯源地位——可向上 `return`（§4.3）。（`{LocalFrame}` 根随 local 轨迁至 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)。）

### 4.2 借阅纪律（2026-10-23 拍板，(a)+(c) 组合 + `IsView` 归类）

`arena T` 引用遵循**普通借阅纪律**，与栈/`*T` 上的借阅同一套规则（core/02 σ 自动机零扩展）：

1. **默认只读共享、可拷贝**：`val n: arena Node = arena.alloc(...)` 及 `f(n)` 传参为只读借阅；引用值可自由拷贝（8B 指针拷贝，不增减任何计数），多别名共存；
2. **`mut` 借阅独占**：`mut n` / `f(mut n)` 与其他一切活跃借阅**词法互斥**（`E0202` 族）；
3. **build-once-read-many 是自然结果**：构造期内持有 `mut` 借阅（独占可写），建成后只留存只读借阅（共享不可写）；相转换由借阅的词法寿命自动完成，**不设专门相位规则**；
4. **否掉内部可变性**：不设 arena 专属的内部可变通道；**变异密集的实体存储场景导向 [`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md) 的 `Handle` 池**；arena 定位于不可变/少变图结构（AST / IR）；
5. **🔬 头号对抗场景（附录第 5 条）**：引用可拷贝（共享语义）时，`mut` 借阅的词法互斥判定边界——拷贝产生的多别名与"构造期持 `mut`、建成冻结"的切换点如何静态判定，留待下一轮 dry-run。

### 4.3 向上返回与形参-实参代换

签名 `fn parse(mut a: BumpArena, src: str) -> arena(a) AstNode`（溯源标注形态 🔬，附录第 4 条）声明返回借阅溯源至形参 `a`；调用点 `val n = parse(mut my_arena, src)?` 自动完成代换 $\text{Origin}(n) = \{\texttt{my\_arena}\}$。返回类型中的 arena 溯源标注是签名级契约的一部分，调用方仅凭 `.jni` 签名即可静态溯源——与 core/03 §3.3 返回视图分层规则同构（arena 形参视同"恰一个视图源参数"的直通位）。

### 4.4 `E0203` 精化：寿命比较禁令与同域豁免（2026-10-23 拍板）

**寿命比较禁令（L0）**：视图（含 `arena T` 借阅引用）不得驻留于**比其 Origin 源更长寿**的位置。旧措辞下的各具体禁令均为推论：

- 禁堆驻留（`*T` / `^T` 字段、全局堆容器）：堆对象的寿命不由词法界定，无法静态证"源更长寿" ⟹ 拒；
- 禁错误载荷、禁全局 `static`、禁 `return` 给更长寿宿主：同理为推论；
- 旧 `E0207` 返回分层规则在 `Origin` 演算层面与本禁令一致，条文形态由 core/03 同步修订承载。

**同域豁免（L0）**：`Origin = {arena}` 的引用可存入**同一 arena** 的对象字段——引用者与源同寿命（同死于域复位），寿命比较恒成立。这使 arena 内对象互指（AST / IR 图的父子、兄弟、交叉引用边）天然合法：

```jenny
pub fn link_child(mut arena: BumpArena, mut parent: arena AstNode) -> arena(a) AstNode {
    val child: arena AstNode = arena.alloc(AstNode { kind: 2 })
    parent.kids.push_in(arena, child)    // ✅ 同域豁免：child 与 parent 同死于域复位
    return child
}
```

跨域存储仍禁：`Origin = {arena_a}` 的引用存入 `arena_b` 的对象，仅当可静态证 `arena_a` 比 `arena_b` 长寿（推论见 §4.5）方合法，否则 `E0203` 拒绝。

### 4.5 两条推论（不再单独立法）

1. **跨区域写入先序律（旧 `E0209_ARENA_PTR_ESCAPE` → 推论）**：将 $\text{Origin} = \{b\}$ 的引用写入 $\text{Origin} = \{a\}$ 的对象字段，寿命比较禁令要求 $b$（源）比 $a$（引用者）长寿。对局部 `BumpArena` 绑定，LIFO 析构序使该条件静态可判：**合法当且仅当 $a \equiv b$ 或 $b \prec_{\text{decl}} a$**（$b$ 先于 $a$ 声明 ⟹ $a$ 先于 $b$ 复位）。同级后声明兄弟 Arena、不同 Arena 形参互写，因声明序/形参序无法证明源更长寿而被拒；
2. **`reset()` 独占访问（旧 `E0202_ARENA_INVALIDATION` → 推论）**：存在活跃借阅（$p$ 处于 $\text{Live}(p)$）时 `arena` 被冻结（core/03 §3.2，冻结名单含 `{arena}` 根）；`reset()` 与 `own arena` 均需独占访问，与冻结冲突，静态拒绝。

### 4.6 视图元素容器（core/03 §1.3 回归条件落地）

core/03 §1.3 裁定：MVP 禁止构造视图元素容器（`Vec<str>` 报 `E0203`），回归条件为 Arena 轨道落地后按"元素为视图 → 容器整体传染为视图 + Origin 并集传播"规则加回。2026-10-23 第二轮后，回归承载为**本卷显式 arena**（`stack.alloc` 切片的补充场景见 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)）。在寿命比较禁令下，该规则的表述自然闭合（容器与元素同域则寿命相等，同域豁免涵盖）：

1. **整体传染**：元素满足 $\text{IsView}$ 的容器，其底层缓冲经 arena 承载时，**容器整体判定为视图**，继承全部视图公理；
2. **Origin 并集传播**：$\text{Origin}(\text{容器}) = \{\texttt{arena}\} \cup \bigcup_i \text{Origin}(\text{元素}_i)$——元素视图的数据源（如被 `split` 的母串）与承载缓冲的 arena 根一并进入冻结名单；
3. **典型场景**：`fn split(mut a: BumpArena, s: str) -> Vec<str>`——元素零拷贝投影母串，缓冲零堆分配，随域复位批量死亡。

> core/00 §4.1 引用矩阵 Arena 行与 core/03 §3.1/附录 A 的对端条文由主线同步修订；本卷按新措辞引用（页首出处声明）。旧稿"矩阵视图 ❌ 格与同域豁免的表述边界"🔬 项已由重建模解决（附录）。

---

## 5. 引用规则（按 `E0203` 精化矩阵化）（L0）

> **本节验证状态**：矩阵按 §0.1 第 2 条新措辞重写（引用者 = arena 对象字段）；反向持有关系由寿命比较禁令推出；core/00 §4.1 对端矩阵同步修订由主线承载。

| 被引用者（存入 arena 对象字段） | 裁定 | 机制与理由 |
| :--- | :-: | :--- |
| 栈值 `T`（内联字段） | ✅ | 值内联于域内存，随域复位批量死亡；`NeedsDrop(T)` 字段经 `cleanup_head` 节点析构（§3.1） |
| `*U` | ✅ | 原生对象图随域复位经 `cleanup_head` 逆序级联释放；`E0213` 禁阻塞/`AllocGC` 析构驻留 |
| `String` / `Vec` | ✅ | `String` 元素/字段经 `cleanup_head` 执行 `jn_str_release`；容器按 §7.2 三级扩容协议管理 |
| 同一 arena 的借阅引用（`arena U`，`Origin = {arena}`） | ✅ **同域豁免** | §4.4：同死于域复位，寿命比较恒成立；AST/IR 图互指通道 |
| 先声明兄弟 arena 的引用（`b ≺_decl a`） | ✅（推论） | §4.5 第 1 条：源比引用者长寿，LIFO 可静态证 |
| 视图（`str` / `[]T`，源在域外） | 寿命比较 | 源比域长寿则 ✅（如 `{LocalFrame}` 源，域先于帧死——`stack.alloc` 切片见 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)）；否则 ❌（`E0203`） |
| `^U`（vNext） | ✅ | `gc_trace_head` 追踪链：槽位存零 `root_rc` 8B 裸指针（堆内边语义，next/03 §4.2 写屏障），由 `__gc_root` 穿透保活（§7.1） |
| `Handle<T>`（vNext） | ✅ | 8B `{idx, gen}` 纯值（`TrivialCopy`），拷贝入域无所有权义务；借阅计数与域复位的交互 🔬（附录第 2 条） |

**反向持有（谁可持有 `arena T` 借阅）——由寿命比较禁令统一推出**：

| 引用者 | 裁定 | 理由 |
| :--- | :-: | :--- |
| 栈绑定（词法寿命 ≤ arena 作用域） | ✅ | 引用者先于源死，寿命比较恒成立；受借阅纪律与冻结公理管辖 |
| 同一/后声明 arena 的对象字段 | ✅ / 寿命比较 | §4.4 同域豁免、§4.5 先序推论 |
| `^T` 对象字段 / 全局堆容器 | ❌ | 托管对象寿命由 GC 决定，无法静态证"arena 更长寿" ⟹ 推论拒绝（跨域存储禁令） |
| 错误载荷 | ❌ | 冒泡后寿命不可界 ⟹ 推论拒绝 |
| `static` / `@tls static` | ❌ | 推论拒绝 |

**范畴事实（非禁令）**：`arena T` 借阅引用无 `own` 形态——`own` 移交只发生在同一表示内部的所有权指针之间（core/00 §4.1 铁律 2），借阅引用不是所有权指针；arena 对象迁入其他域必须显式构造（新分配 + 逐字段拷贝，跨域迁移 API 归 [`./06_domain_boundary.md`](./06_domain_boundary.md)）。

---

## 6. 线程亲和：域私有 `!Send`（L0）

> **本节验证状态**：誊写自 core/00 §7.1（2026-10-22 落锤，保留不动）；纤程迁移交互 🔬（附录第 7 条）。

- **落锤条款（core/00 §7.1）**：托管堆域、`Handle` 池、**Arena 均 `!Send`**——计数非原子、池/域绑定线程；域内对象、句柄、`BorrowGuard` 一律不得跨线程。
- **轨道 2（本卷唯一轨道）`!Send`**：`BumpArena` 为栈绑定值（`UniqueMove`），`!Send` 由结构归纳得出（内含域私有元数据）；`arena T` 借阅引用 `!Send`。
- **TLS 帧栈的线程亲和**随 local 轨迁至 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)（帧私有，同栈域）。
- **纤程迁移交互 🔬（附录第 7 条）**：显式 `mut arena: BumpArena` 借阅跨 `.await` 挂起点、纤程在 `StrandSerial` 域内迁移时，借阅纪律与 next/02 `E0706` 族条款的精确覆盖关系，留待评审。

---

## 7. 与托管堆的衔接（L0）

> **本节验证状态**：誊写自 next/03 §3.2 第 3 条 + 旧卷 §5.2 容器三级扩容协议（保留不动，按统一 8B 裸指针表示对齐）；Spill 触发细节 🔬（附录第 8 条）。

### 7.1 arena 内 `GcTrace` 对象的追踪链

- **登记**：arena 内分配 `GcTrace(T)` 对象/容器时，在 arena 内碰撞分配 `JnArenaGcTraceNode` 挂入 `arena.gc_trace_head`（零堆分配）；**`BumpArena` 自身经内嵌 `JnGcCompositeRoot`（`__gc_root`）链入当前域 `composite_roots`**——首次挂载时注册一次，其 `trace_fn` 穿透 `gc_trace_head` 全链；
- **堆内边语义**：arena 内 `^U` 槽位统一存**零 `root_rc` 的 8B 裸指针**（next/03 §3.2 复合根公理）；写入经 `jn_gc_write_barrier` 维护 `HEAP_STATE` 单调入度（next/03 §4.2），销毁时不逐元素 `release`；
- **复位切断**：域复位第 ① 步摘除 `__gc_root` 并置 `gc_trace_head = NULL`（§2），此后域内 `^U` 槽位不再保活；孤立子节点留待下次 GC 回收——**按 O(1) 批量回拨设计，回拨时不做逐元素 `HEAP_UNIQUE` 级联遍历**（该豁免的完备性论证 🔬，附录第 1 条）；
- **跨堆环破除**：`^A` 与 arena 内对象互指的环，其追踪与 `^A -> *B -> ^A` 同构（next/03 §7 规则 2：显式工作栈 `MarkStack` 穿透，严禁 C 栈递归）；域复位后残留的环由 GC mark-sweep 正常回收。

### 7.2 arena 变长容器三级扩容与 Spill 降级协议

誊写自旧卷 §5.2（保留不动）：

1. **初始同源分配**：容器头与初始 `RawBuf` 在所属 arena 内碰撞分配（`is_spilled = false`），0 全局堆 `malloc`；元素级清理/追踪挂钩按 §3.1 双链静态选择；
2. **尾端原地零拷贝扩容**：`push` 触发扩容且 `is_spilled == false` 时，若 `buf.ptr + old_bytes == arena.bump_ptr`（恰居域尾）且剩余空间充足，直接后推 `bump_ptr`——0 拷贝、0 旧块浪费（命中率数字为目标值，待实测）；
3. **受阻/满载 Spill 降级**：尾端被堵或容量不足时，`RawBuf` 立即降级至全局独占堆（防域内僵尸死区、撑爆固定 arena）：首次降级在 arena 内分配地址恒定的 `JnArenaCleanupNode` 挂入 `cleanup_head`（§3.1）；域复位第 ② 步 `free(heap_data_ptr)`；
4. **提前 `drop` 幂等摘除**：见 §2。

### 7.3 `in_finalizer` 守卫

域复位第 ② 步全程处于当前域 `in_finalizer` 守卫内（next/03 §6.1），清理节点的 `drop_fn` 绝不触发 GC 收集；与 `E0213` 编译期半构成双防线。

---

## 8. 静态防线汇总（L0）

> **本节验证状态**：按两轮裁定重排为"公理层 / 推论层"两档；`E0213`、线程亲和为誊写保留；local 轨相关行已迁出（§0.3）。

### 8.1 公理层（独立立法）

| 编号 | 规则 | 机制 | 出处 |
| :---: | :--- | :--- | :--- |
| 1 | **`E0203` 寿命比较禁令（精化版）** | 视图/借阅引用不得驻留比 Origin 源更长寿的位置；**同域豁免** arena 内互指 | §0.1 第 2 条（2026-10-23 拍板）；core/03 §3.1 对端条文主线同步修订 |
| 2 | **普通借阅纪律** | 只读共享可拷贝 / `mut` 独占词法互斥；build-once-read-many 自然结果；变异密集 → `Handle` 池 | §0.1 第 3/8 条（2026-10-23 拍板） |
| 3 | `E0207` 返回分层 | 返回借阅/视图的 Origin 溯源分层（arena 形参直通位，§4.3） | core/03 §3.3 + §4.3 |
| 4 | `E0213`（arena 投影） | 禁阻塞/`AllocGC` 副作用 `drop` 驻留 Arena | 旧卷 §5.2 / core/02（誊写） |
| 5 | 域私有 `!Send`（`E0704` 同族） | `arena T` 借阅、`BumpArena` 禁跨线程 | core/00 §7.1（2026-10-22 落锤） |

### 8.2 推论层（不再单独立法，§0.3）

| 旧规则 | 推论内容 | 推出它的公理 |
| :--- | :--- | :--- |
| `E0209_ARENA_PTR_ESCAPE`（先序律） | 跨区域写入合法 ⟺ $a \equiv b \lor b \prec_{\text{decl}} a$ | `E0203` 寿命比较 + LIFO 析构序（§4.5.1） |
| `E0202_ARENA_INVALIDATION` | 活跃借阅期 `reset()` / `own arena` 静态拒绝 | core/03 §3.2 冻结公理 + 独占访问要求（§4.5.2） |
| "禁 `own` arena 指针" | `arena T` 借阅无 `own` 形态 | 范畴事实：借阅非所有权指针（§0.1 第 1/8 条） |
| ~~`E0209_LOCAL_ARENA_ESCAPE`~~ | 已迁出本卷 | 07 卷：视图公理推论（[`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) §5） |

---

## 附录：待拍板清单（🔬 汇总，2026-10-23 第二轮后复审）

> 全部条目指回 [`mvp/specs/core/00_memory_model.md`](../../mvp/specs/core/00_memory_model.md) 附录 B **第 3 条**（Arena 卷缺位登记）；条目 2 联动**第 8 条**（Handle 裁定点）；条目 3 联动**第 1 条**（跨域迁移通道，归 06 卷）。本卷不拍板其中任何一项。

### A. 已由 2026-10-23 两轮裁定解决（登记备查，不再待拍板）

| 旧条目 | 解决方式 |
| :--- | :--- |
| 旧稿：视图元素容器与运行期借阅通道的叠加形态 | 重建模后容器整体传染为视图 + arena 借阅为静态借阅，叠加规则收敛为 §4.2/§4.6 的直接适用；运行期借阅仅承接静态判不出的场景（剩余边界见第 2 条 🔬） |
| 旧稿：core/00 §4.1 矩阵"视图 ❌"格与同域豁免的表述边界 | `E0203` 精化为寿命比较 + 同域豁免后自然闭合（§4.4/§5）；对端矩阵条文修订为文书工作（主线） |
| 旧稿：反向持有关系（`^T` 字段/错误载荷持 arena 指针的合法性） | 由寿命比较禁令统一推出 ❌（§5 反向持有表），无需单独立法或拍板 |
| 旧稿：先序律 / `E0209_ARENA_PTR_ESCAPE` / `E0202_ARENA_INVALIDATION` 的立法必要性 | 全部降级为推论（§0.3/§4.5），立法必要性消解 |
| 旧稿：local 轨双轨对比、`*in(local) T` 类型构造器形态、`E0209_LOCAL_ARENA_ESCAPE` 立法 | 第二轮第 6 条：local 轨蒸发为零新类型构造器，整类问题随概念移除消解；剩余机制 🔬（帧容量预算、`NeedsDrop` 织入）迁至 07 卷附录 |

### B. 待拍板（🔬 存续 + 新增）

| # | 位置 | 待拍板项 |
| :---: | :--- | :--- |
| 1 | §7.1 | **逐对象计数豁免的完备性论证**：域复位跳过逐元素 `HEAP_UNIQUE` 级联遍历、孤立子节点留待下次 GC 的完备性——须论证"摘根后域内 `^U` 槽位不再被任何存活路径读取"（含 `weak ^U` 升级窗口、复位与并发读竞态在 `!Send` 域私有前提下是否整类消除），指向 core/00 附录 B 第 3 条 |
| 2 | §5 / §4.2 | **与运行期借阅计数通道的交互**：(a) `Handle<T>` 字段入域时，域复位是否须强制核查未决借阅（guard 存活期跨过复位点的处置：静态冻结 vs 运行期 panic）；(b) **静态借阅判不出的变异密集场景从 arena 跌入 `BorrowGuard`/`Handle` 通道的判定边界与迁移路径**——规范未写死，指向 core/00 附录 B 第 3/8 条 |
| 3 | §5 | **跨域迁移 API 的接口形态**：arena 对象显式构造迁入其他域（新分配 + 逐字段拷贝）的 API 形态归 [`./06_domain_boundary.md`](./06_domain_boundary.md)，指向 core/00 附录 B 第 1/3 条 |
| 4 | §1.2 / §4.3 | **分配 API 返回形态与签名溯源标注**（第二轮后重写）：`arena.alloc(T{...})` 方法形态 vs 其他候选；签名溯源标注 `arena(a)`（旧 `*in(a)` 对应物）的表面语法；`own arena` 移交与 `Origin = {arena}` 返回值的组合契约形态——随记号更名一并由命名提案批量拍板追认，指向 core/00 附录 B 第 3 条 |
| 5 | §4.2 | **🔬 头号对抗场景（2026-10-23 第二轮登记）：引用可拷贝（共享语义）时 `mut` 借阅的词法互斥判定边界**——`arena T` 归 `IsView` 家族后引用默认只读共享且可自由拷贝（§0.1 第 8 条），多别名共存与"构造期持 `mut`、建成冻结只读"的切换点如何静态判定（`mut` 借阅独占与可拷贝性的表面张力），留待下一轮 dry-run 对抗验证，指向 core/00 附录 B 第 3 条 |
| 6 | §3.1 | **`BumpArena` 底层块管理细节**：块链表增长策略、固定容量 vs 可增长、`BumpArena.new(cap)` 容量语义与 OOM 处置，指向 core/00 附录 B 第 3 条 |
| 7 | §6 | **显式 arena 借阅跨 `.await` 的纤程迁移处置**：`mut arena: BumpArena` 借阅随纤程在 `StrandSerial` 域内迁移时与 `E0706` 族条款的覆盖关系，指向 core/00 附录 B 第 3 条 |
| 8 | §7.2 | **Spill 触发判定的精确形态**：尾端判定在多容器交错分配下的误 Spill 率与 `is_spilled` 不可回迁性，待原型实测，指向 core/00 附录 B 第 3 条 |
| 9 | 页首 / §0.1 第 7 条 | **记号更名 `arena T` 的批量拍板追认**：本卷按命名提案 P1 局部先行落地，待提案整体拍板时追认（含与 `*T`/`^T` 记号族的协调性复审），指向命名提案 [`../../../plan/naming_unification_proposal.md`](../../../plan/naming_unification_proposal.md) |

### C. 迁至 07 卷的 🔬（本卷留指针）

| 条目 | 去向 |
| :--- | :--- |
| 帧容量预算数值（虚拟预留/提交粒度） | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 附录第 2 条 |
| `NeedsDrop` 元素帧出口逆序逐元素析构的织入义务 | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 附录第 4 条 |
| local 轨动态尺寸 ABI / 跨 `.await` 论证 | 随 `stack.alloc` 切片形态整体重述于 07 卷 §2/§5 |

---

[^handles]: **原设计**：旧卷 §5.2 表述"词法栈/Arena/`static` 直接持有 `^B` 时持有全局托管句柄池中的引用计数根句柄"。**改写理由**：用户已裁定放弃句柄/裸指针双表示（next/03 §0.1 第 2 条），统一为 8B 裸指针 + 影子帧根枚举 + 对象头 `root_rc`；本卷凡涉 `^U` 槽位一律按 next/03 现行表示陈述。

[^notation]: **沿革**：旧记号 `*in(arena) T`（archive v2.0 §5.2 起）在"存储适配版 `*T`"建模下以 `*` 前缀表"指针"；2026-10-23 重建模后 arena 引用是借阅而非所有权指针，`*` 前缀主动误导，故更名关键字轨 `arena T`（命名提案 P1 局部先行，🔬 待批量拍板追认，附录第 9 条）。库类型名 `BumpArena` 不动。
