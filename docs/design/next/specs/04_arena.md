# Jenny vNext 规范 · 04：Arena（`arena T`：运行期校验胖指针 + 单所有者批量分配域）

> **层级**：vNext 候选（deferred 特性回归时的目标文本），节内标注 L0（公理）/ L1（表面）/ L2（性能目标）。**MVP 准出前编译器不实现本卷任何特性。本卷是评审与纸面推演对象，不是实现依据。**
> **验证状态**：**全卷草案**——2026-10-23 三轮用户拍板：第一轮借阅模型重建模、第二轮概念收敛（local 轨蒸发迁至 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)、记号定 `arena T`）、**第三轮 `arena T` 从静态视图改为运行期校验 16B 胖指针**（离开 `IsView` 家族，自引用结构零标注合法）——见 §0.1。保留机制（三步析构序、`!Send`、托管堆衔接）未动；域级元数据字段不变但迁入地址稳定的控制块（§3）。L2 性能数字一律为**目标值（待实测）**；每章附本节验证状态行。
> **机制权威出处**：
> - 拍板裁定：2026-10-23 三轮共十四条（§0.1）；
> - 保留机制主出处：[`./03_gc_and_managed_heap.md`](./03_gc_and_managed_heap.md) §3.2 第 3 条（`gc_trace_head` 追踪链、三步严格析构序）；
> - 运行期校验与诊断纪律：[`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md)（abort 级 panic、逻辑点位不用裸地址、诊断机制非安全网、逻辑正确性归用户；控制块物理回收延迟与 Handle 裁定点 1 同构先例，next/05 附录 A-1）；
> - 内存模型定位：[`mvp/specs/core/00_memory_model.md`](../../mvp/specs/core/00_memory_model.md) §1 域表 Arena 行、§2.2 析构两阶段、§7.1 域亲和落锤（2026-10-22）——**§1/§3.2/§4.1 的对端条文（域表 Arena 行、表示矩阵、引用矩阵）由主线按第三轮措辞同步修订**；
> - 视图公理：[`mvp/specs/core/03_views_and_origin.md`](../../mvp/specs/core/03_views_and_origin.md) §3——`E0203` 同域豁免条款的**动机已被第三轮吸收**（`arena T` 不再是视图），豁免原则本身保留，对端标注由主线承载（§6）。
> **旧卷出处映射**（只读证据存档）：[`archive/v2.0/specs/01_memory_and_ownership.md`](../../archive/v2.0/specs/01_memory_and_ownership.md) §5.2 与 [`archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md`](../../archive/v2.0/specs/JENNY_FORMAL_SPEC_v2.0.md) §4.4——"双轨"轨道 1 已蒸发（第二轮），混血建模与否静态立法已被第一轮否弃，静态生命期约束路径已被第三轮整体降级为优化，旧卷仅作机制史证。
> **回归前置条件**：① next/03 页首三阶段验证通过；② 本卷附录 🔬 清单逐项拍板（含检查消除实测与计数粒度）；③ core/00/core/03 对端条文同步修订（主线）。在此之前本卷仅为评审与推演对象。
> **命名纪律**：记号 `arena T` 保留（命名提案 [`../../../plan/naming_unification_proposal.md`](../../../plan/naming_unification_proposal.md) P1 局部先行落地，🔬 待批量拍板追认）；库类型名 `BumpArena` 不动。
> **MVP 边界衔接**：MVP 无 Arena；本卷与 MVP 不一致处以 MVP 裁定为准。

---

## 0. 全卷裁定总览（L0）

> **本节验证状态**：§0.1 为 2026-10-23 三轮用户拍板原文固化；§0.2/§0.3 誊写既有出处；待评审复核。

### 0.1 2026-10-23 用户拍板裁定（三轮，全卷冻结依据）

**第一轮：借阅模型重建模（五条）**

1. **显式 arena = 单所有者 + 批量分配域**：`arena` 绑定是域内存的唯一所有者；对象无个体析构权与个体所有权，死亡 = 域复位批量析构；删除旧卷"存储适配版 `*T`、禁 `own`"混血建模。（分配产物的语义经第三轮第 8 条修订为运行期校验胖指针，见下。）
2. **`E0203` 精化**：视图禁令改为寿命比较禁令 + 同域豁免。（第三轮第 13 条：同域豁免动机消失——`arena T` 离开 `IsView` 家族后 arena 内互指天然合法；豁免原则保留，对端条文主线标注。）
3. **变异别名 (a)+(c) 组合**：普通借阅纪律 + 变异密集导向 [`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md) 的 `Handle` 池。（第三轮第 12 条：可拷贝性使词法互斥失效，运行期域级计数接管，见下。）
4. **先序律降级为推论**。（第三轮后进一步降级：静态禁令废止，仅存于检查消除优化，§0.3。）
5. **`reset()`/域销毁需独占访问（冻结公理推论）**。（第三轮后修订：静态独占废止，存活标志即时失效 + 解引用 panic 接管，§2。）

**第二轮：概念收敛（三条）**

6. **local arena 蒸发为零新类型构造器**：`stack.alloc<T>(n: i64) -> []T`（[`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)）；本卷为纯显式 arena 单域专卷。
7. **记号定 `arena T`（关键字轨）**：命名提案 P1 局部先行，🔬 待批量拍板追认。
8. ~~`arena T` 归 `IsView` 家族~~——**已被第三轮第 8 条 supersede**（登记备查）。

**第三轮：运行期校验胖指针（七条，本卷现行语义）**

8. **`arena T` = 16B 胖指针 `{ ctrl: *ArenaControl, obj: *T }`**：`TrivialCopy` 可自由拷贝；**离开 `IsView` 家族**（不再是视图）——可存入 struct 字段、堆对象、容器，自引用 Document 模式零标注合法（§5）。背景：静态生命期约束难以表达自引用结构（`IsView` 传染误杀自包含 struct、Origin 根坍缩冻结过度），运行期约束相对容易，故运行期检查作为初步方案。
9. **控制块堆置**：`BumpArena` 句柄可自由移动/拷贝语义不变；控制块（bump 状态、`cleanup_head`、`gc_trace_head`、存活标志、借阅计数）地址稳定。存活校验 = 解引用时读控制块存活标志/代际；失效 = **abort 级 panic**；诊断纪律全套继承 next/05（消息携逻辑点位与句柄逻辑值、不用裸地址、诊断机制非安全网、逻辑正确性归用户）。
10. **控制块物理回收延迟到域/进程拆解，逻辑失效即时**（翻存活标志）——与 Handle 裁定点 1（next/05 附录 A-1）同构先例：staleness 检测永不读已释放内存（§3.2）。
11. **静态 Origin 分析降级为检查消除优化**：能静态证明词法不逃逸的解引用免插校验（类似边界检查消除）；**ABI 恒 16B 不分叉**，消除仅发生在使用点（校验指令），不改变任何表示。🔬 消除率与无误消除论证待实测（附录第 5 条）。
12. **变异别名运行期轨**：引用可拷贝使词法互斥失效——控制块内置**域级借阅计数**（RefCell 式：正数读者 / -1 写者；粒度 = 整个 arena 域，粗粒度换取确定性），冲突 panic；静态可证处免除（与第 11 条同一消除通道）。🔬 粒度（域级 vs 逐对象侧表）待拍板，建议域级起步（附录第 6 条）。
13. **`E0203` 同域豁免动机消失**：`arena T` 不再是视图，arena 内互指天然合法；core/03 §3.1 豁免条款由主线标注"动机已被第三轮吸收，原则保留"；本卷引用规则章按此改写（§6）。
14. **线程规则不变**：域私有 `!Send`（core/00 §7.1，§7）。

### 0.2 保留不动的已核验机制（三轮裁定均不触及）

- **三步严格析构序**（next/03 §3.2 第 3 条）：① 摘除 GC 复合根并 `gc_trace_head = NULL` → ② 逆序执行 `cleanup_head` → ③ 回拨 `bump_ptr` 或释放底层块（§2）；
- **域级元数据字段集**（bump 状态、`cleanup_head`、`gc_trace_head`、内嵌 `JnGcCompositeRoot`）——字段不变，第三轮仅将其迁入地址稳定的堆置控制块（§3）；
- **域私有 `!Send`**（§7）；
- **与托管堆的衔接**（`gc_trace_head` 追踪链 + 内嵌复合根，§8）；
- **批量死亡与逐对象零计数**：域内对象无对象头、无 `root_rc`、无逐对象标记位（§3.3）。

### 0.3 旧静态规则的最终地位（三轮收敛后）

| 旧独立规则 | 最终地位 | 机制承接 |
| :--- | :--- | :--- |
| `E0209_ARENA_PTR_ESCAPE`（先序律 `b ≺_decl a`） | **静态禁令废止** | 跨 arena 存储合法（胖指针自带控制块）；失效访问由运行期存活校验兜底；声明序仅存于检查消除优化（§4.3） |
| `E0202_ARENA_INVALIDATION`（冻结 `reset()`） | **静态禁令废止** | `reset()` 不再需静态独占；存活标志即时失效 + 解引用 abort panic 接管（§2/§4.1） |
| "禁 `own` arena 指针" | **范畴事实**（不变） | 胖指针是 `TrivialCopy` 借阅句柄，`own` 无意义 |
| ~~`E0209_LOCAL_ARENA_ESCAPE`~~ | **已迁出**（不变） | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) §5（视图公理推论） |
| 第二轮"静态借阅纪律为主、词法互斥" | **降级为优化** | 运行期域级计数为主（§4.2），静态可证处免插校验（§4.3） |

### 0.4 与旧卷 §5.2 的实质性差异

| # | 旧设计（archive v2.0） | 本卷（2026-10-23 三轮裁定） | 理由 |
| :---: | :--- | :--- | :--- |
| 1 | 双轨：`*in(local) T` + `*in(arena) T` | 单域专卷；local 蒸发为 `stack.alloc`（07 卷） | 第二轮第 6 条 |
| 2 | arena 指针 = 存储适配版 `*T`（8B 所有权指针混血） | `arena T` = **16B 胖指针**（`TrivialCopy` 借阅句柄），运行期校验 | 第三轮第 8 条；自引用结构困境 |
| 3 | 逃逸/先序/冻结静态单独立法（`E0209`/`E0202` 族） | 静态禁令全部废止；运行期存活校验 + 域级借阅计数接管；静态分析降级为检查消除优化 | 第三轮第 9/11/12 条 |
| 4 | 记号 `*in(arena) T` | 记号 `arena T` 🔬 待命名提案批量追认 | 第二轮第 7 条 |
| 5 | arena 内 `^U` 槽位走句柄池 | 统一 8B 裸指针 + 对象头 `root_rc` | next/03 §0.1 第 2 条[^handles] |
| 6 | `E0215` 含 GC 搬迁悬垂条款 | 不搬运 | 非移动 mark-sweep 裁定 |

---

## 1. 域定义、分配 API 与物理表示（L1 表面 / L0 机制）

> **本节验证状态**：物理表示为第三轮第 8 条落地（新写）；分配 API 表面形态 🔬（附录第 4 条）。

### 1.1 定位：单所有者 + 批量分配域

1. **唯一所有者**：`var arena = BumpArena.new(cap)` 绑定是域内存的唯一所有者（`UniqueMove` 句柄，§3.1）；域内对象无个体所有权、无个体析构权，死亡统一发生在域复位点（§2）；
2. **分配产物 = 16B 胖指针借阅句柄**：`arena.alloc(...)` 返回 `arena T` = `{ ctrl, obj }`（§1.2），`TrivialCopy`，自由拷贝、自由存入任何位置（§6）；
3. **有效性 = 运行期校验**：胖指针的安全性不由静态生命期担保，而由解引用时的控制块存活校验担保（§4.1）；失效访问 = abort 级 panic；
4. **批量死亡**：内存峰值 = 域存活期累计分配量；域内对象无法单独提前释放（Spill/提前 `drop` 幂等摘除除外，§2/§8.2）；
5. **显式传递**：arena 经 `mut arena: BumpArena` 形参显式传递；分配产物可向上 `return`——`arena T` 是值，**无需任何溯源标注**（第二轮的 `arena(a)` 签名标注候选随之废弃，§4.4）。

### 1.2 物理表示（L0，第三轮第 8 条）

```c
typedef struct JnArenaRef {
    JnArenaControl* ctrl;   /* 指向地址稳定的堆置控制块（§3.2） */
    void*           obj;    /* 指向域内对象载荷 */
} JnArenaRef;               /* 16B，TrivialCopy；ABI 恒 16B 不分叉（§4.3） */
```

### 1.3 分配 API 与示例

```jenny
pub fn parse_expr(mut arena: BumpArena, src: str) -> arena AstNode ! ParseError {
    val node: arena AstNode = arena.alloc(AstNode { kind: 1 })  // 16B 胖指针，Origin 标注不需要
    return node                              // ✅ arena T 是值：自由返回，失效访问由运行期校验兜底
}

fn compile_unit(src: str) -> i64 ! ParseError {
    var arena = BumpArena.new(4096)          // 句柄 = 域内存唯一所有者
    val root = parse_expr(mut arena, src)?
    return count_nodes(root)                 // 只读共享：自由拷贝传参
} // arena 词法作用域结束：存活标志即时失效 → 三步析构序（§2）
```

**API 形态 🔬（附录第 4 条）**：`arena.alloc(T{...})` 方法形态为候选写法，随记号更名一并由命名提案批量拍板追认。

---

## 2. 域复位语义与三步析构序（L0）

> **本节验证状态**：三步序逐字誊写自 next/03 §3.2 第 3 条（保留不动）；复位前提按第三轮第 9/10 条重写（静态独占 → 存活标志即时失效）。

**域复位（Domain Reset）**是 arena 域唯一的死亡触发：`arena` 词法作用域结束（编译器织入 `BumpArena_drop(&arena)`）或显式 `arena.reset()`。

**复位前提（第三轮修订）**：不再需要静态独占访问——`reset()` 随时可调用；复位**第 0 步**翻控制块存活标志（`alive = false`，逻辑失效即时，§3.2），此后任何经胖指针的解引用触发 abort 级 panic（§4.1）。旧 `E0202_ARENA_INVALIDATION` 静态冻结条款废止（§0.3）。

**三步严格析构序**（逐字保留，前置第 0 步翻存活标志）：

0. **逻辑失效**：控制块 `alive = false`（1 条写指令，O(1)）；
1. **先摘 GC 根**：从当前域 `composite_roots` 双链表摘除内嵌 `JnGcCompositeRoot`（O(1) 独立摘除），并置 `gc_trace_head = NULL`——切断 GC 扫描入口；孤立子节点留待下次 GC 回收（正确性兜底由 GC 追踪承担，next/03 §2.2 第 5 条），**复位不做逐对象 `HEAP_UNIQUE` 级联遍历**；
2. **逆序执行 `cleanup_head`**：沿清理链逆序执行各节点 `drop_fn`（已 Spill 缓冲区、`String` RC 母串、`*U` 独占子对象）；全程 `in_finalizer` 守卫，绝不触发 GC；`drop_fn` 静态约束与 `E0213` 同源；
3. **回拨 bump 游标 / 释放底层块**：`reset()` 回拨 `bump_ptr` 至域起始（存活标志重新置位）；`BumpArena_drop` 向 OS 释放底层块。O(1)，无逐对象访问。

**控制块不随复位释放**（第三轮第 10 条）：存活标志保持 `false`，供残存胖指针的 staleness 检测读取；物理回收延迟到域/进程拆解（§3.2）。

**次序论证（誊写保留）**：先摘根再析构——清理期间若有 GC 发生不会经 `gc_trace_head` 追踪到半销毁对象。与 next/03 §3.3 异步帧"根摘除与帧析构同点"同构。

**提前 `drop` 幂等摘除（零 Double-Free，誊写保留）**：容器显式 `v.drop()` 时先析构 `[0..len)` 活跃元素（当 `NeedsDrop(T)`），再于 `is_spilled == true` 时 `free(cleanup_node->heap_data_ptr)` 并将清理节点置空失活；域复位跳过已失活节点，精确一次释放。

---

## 3. 域级元数据：句柄与控制块布局（L0 布局）

> **本节验证状态**：字段集誊写保留；句柄/控制块二分与物理回收延迟为第三轮第 9/10 条落地（新写）；块管理细节 🔬（附录第 9 条）。

### 3.1 `BumpArena` 句柄（可移动）与 `ArenaControl` 控制块（地址稳定）

```c
/* 用户侧句柄：UniqueMove，可自由移动/入 struct 字段；全部可变状态在控制块 */
typedef struct BumpArena {
    JnArenaControl* ctrl;
} BumpArena;

typedef struct JnArenaCleanupNode {
    struct JnArenaCleanupNode* prev;
    void (*drop_fn)(void* heap_data_ptr);
    void* heap_data_ptr;                      /* 已 Spill 的全局堆缓冲区（或域外资源句柄） */
} JnArenaCleanupNode;                         /* 24B，域内碰撞分配，地址恒定 */

typedef struct JnArenaGcTraceNode {
    void*                     var_addr;
    JnGcTraceFn               trace_fn;       /* 编译器生成的穿透追踪函数（next/03 §7） */
    struct JnArenaGcTraceNode* next;
} JnArenaGcTraceNode;                         /* 域内碰撞分配，零堆分配 */

typedef struct JnArenaControl {
    uint32_t             alive;               /* 存活标志/代际：reset/drop 第 0 步翻 false（§2） */
    int64_t              borrow_count;        /* 域级借阅计数：正数读者 / -1 写者（§4.2） */
    uint8_t*             bump_ptr;
    uint8_t*             bump_limit;
    JnArenaCleanupNode*  cleanup_head;
    JnArenaGcTraceNode*  gc_trace_head;
    JnGcCompositeRoot    __gc_root;           /* 内嵌复合根：trace_fn 穿透 gc_trace_head（§8.1） */
    /* ... 底层块链表（🔬 附录第 9 条） ... */
} JnArenaControl;                             /* 堆置，地址终身稳定 */
```

设计要点：

- **句柄/控制块二分（第三轮第 9 条）**：`BumpArena` 句柄仅持 `ctrl` 指针，可自由移动（入 `Document` 字段、`own` 移交、随 struct 整体搬迁）；全部可变状态与胖指针校验目标都位于地址稳定的控制块——**句柄移动不影响任何已发出的胖指针**；
- **清理/追踪节点地址恒定**（誊写保留）：节点在域内固定块碰撞分配，绝不内嵌于会被 `realloc` 搬迁的堆数据块头部，绝不指向可移动的栈变量地址；
- **双链正交解耦**（誊写保留）：`cleanup_head` 与 `gc_trace_head` 物理分离。

### 3.2 控制块物理回收延迟（第三轮第 10 条）与论证

- **逻辑失效即时**：`reset()`/`drop` 第 0 步翻 `alive = false`（§2）；
- **物理回收延迟**：控制块本身**不**在域复位时释放，延迟到域/进程拆解统一回收（🔬 精确时点与长驻进程上界，附录第 8 条）；
- **论证（与 Handle 裁定点 1 同构先例，next/05 附录 A-1）**：staleness 检测 = 读控制块存活标志；若控制块随复位释放，残存胖指针的校验将读已释放内存（UB）——物理回收延迟使"失效检测永不读已释放内存"成为结构性质，检测本身绝对安全，失效语义由 abort panic 表达；
- **代价**：每个曾存在的 arena 域残留一个控制块至进程/域拆解（常数级每域一个，非每对象一个）。

### 3.3 逐对象零计数与谱系定位

- **域内对象无逐对象元数据**：无对象头、无 `root_rc`、无标记位；存活单元是整个域；死亡触发 = 词法作用域出口 / `reset()`（静态可定位），复位成本与对象数无关（目标值 O(1)，待实测）；
- **活性追踪 = 编译期注入清理链**：按 `TrivialCopy` / `NeedsDrop` / `GcTrace` 三分静态挂链，运行期不做逐对象活性判定；
- **谱系定位微调（第三轮注记）**：域内存的**回收**仍居死亡确定性谱系最左端词法确定性档（core/00 §1）；但**引用的有效性判定**自第三轮起为运行期校验（存活标志 + 借阅计数），与 `Handle` 同属"显式失效"右端的机制族——对端域表措辞修订由主线承载。

---

## 4. 借阅纪律：运行期轨为主，静态轨为优化（L0）

> **本节验证状态**：§4.1/§4.2 为第三轮第 9/12 条落地（新写）；§4.3 为第三轮第 11 条落地（🔬 待实测）；§4.4 为第二轮条款按第三轮修订。原"头号对抗场景（`mut` 词法互斥边界）"🔬 **已由第三轮裁定解决**（附录 A）。

### 4.1 存活校验（运行期轨，主）

- **校验点**：每次经 `arena T` 胖指针**解引用**（读/写字段、调用方法）时，先读 `ctrl->alive`；为 `false` 则 **abort 级 panic**；
- **诊断纪律（全套继承 next/05）**：panic 不可 `catch`（catch 后继续用失效句柄即逻辑错误）；消息携**逻辑点位**（源码 `file:line:col`）与句柄**逻辑值**（对象类型 + 分配点位），**不用裸地址**，保证确定性；定位为诊断机制非安全网——**逻辑正确性归用户**；
- **消除**：静态可证不逃逸/域必然存活的解引用免插校验（§4.3）。

### 4.2 变异别名：域级借阅计数（运行期轨，主）

引用可拷贝（第三轮第 8 条 `TrivialCopy`）使纯词法互斥失效，变异纪律由控制块内置**域级借阅计数**承接（RefCell 式）：

- **读者/写者协议**：取只读使用点时 `borrow_count++`（用完 `--`）；取 `mut` 使用点时要求 `borrow_count == 0` 并置 `-1`（用完归 0）；冲突 = abort 级 panic（诊断纪律同 §4.1）；
- **粒度 = 整个 arena 域**（粗粒度换取确定性）：任一对象的 `mut` 使用排除整个域的其他活跃使用——与 arena"批量分配、成相使用"（构造相 / 只读相）的定位一致；🔬 粒度细化（逐对象侧表）待拍板，建议域级起步（附录第 6 条）；
- **build-once-read-many 不变**：构造相持写者 lease、建成后仅读者 lease——运行期计数天然表达该形态；
- **静态免除**：编译期可证词法互斥的使用点免插计数操作（§4.3 同一消除通道）；
- **变异密集场景导向不变**：[`./05_handle_and_runtime_borrow.md`](./05_handle_and_runtime_borrow.md) 的 `Handle` 池；arena 定位于不可变/少变图结构（AST / IR）。

### 4.3 静态 Origin 分析 = 检查消除优化（🔬 待实测）

- 静态 Origin/逃逸分析**不再承担正确性**，仅作为**检查消除优化**：能静态证明词法不逃逸、域在使用点必然存活的解引用与借阅，免插存活校验与计数操作（类似边界检查消除）；
- **ABI 恒 16B 不分叉**：消除仅发生在使用点（指令级），表示、传参、签名零变化；
- 🔬 消除率、无误消除论证、与核心分析（core/03 Origin 演算）的复用度待实测（附录第 5 条）。

### 4.4 向上返回与自由存储

`arena T` 是 16B 值：向上 `return`、存入字段/容器/堆对象均**无需签名溯源标注**（第二轮的 `arena(a)` 候选废弃）；失效风险全部转由 §4.1 运行期校验表达。签名 `fn parse(mut a: BumpArena, src: str) -> arena AstNode` 即为完整契约。

---

## 5. 自引用结构：Document 模式（L0，第三轮动因案例）

> **本节验证状态**：第三轮第 8 条动因的落地示例（新写）；待评审复核与 dry-run 场景覆盖。

**困境（第三轮背景）**：struct 拥有 `BumpArena` 且大量字段持有从该 arena 分配的引用（`Document` 拥有 arena + `root`/`index` 引用）。静态路径下：`IsView` 传染使含 `arena T` 字段的 struct 整体变视图（自包含 struct 被误杀）；Origin 根坍缩使 `arena` 字段被自身其他字段永久冻结（`own arena` 入字段即冲突）。运行期胖指针路径下此困境整类消失：

```jenny
pub struct Document {
    arena: BumpArena                     // 拥有域（UniqueMove 字段，句柄可移动，控制块不动）
    root: arena AstNode                  // 自引用：字段持有从自身 arena 分配的胖指针
    index: HashMap<String, arena AstNode>
}

pub fn parse_document(src: str) -> Document ! ParseError {
    var arena = BumpArena.new(4096)
    val root = parse_expr(mut arena, src)?
    var index = HashMap.new()
    index.insert(String.from("root"), root)   // TrivialCopy 16B：自由拷贝入容器
    return Document { arena: arena, root: root, index: index }  // own 移交句柄入字段，零标注
}

pub fn serve(doc: *Document) -> str ! ServeError {
    return doc.root.title()              // 解引用经控制块存活校验（§4.1）
}
```

**零标注成立的理由**：

1. 胖指针自带 `ctrl`——有效性判定**不需要**知道引用与 arena 的词法关系，控制块地址稳定使句柄（`arena` 字段）随 `Document` 任意移动、返回、堆驻留均不影响已发出指针；
2. `Document` 不是视图（不含 `IsView` 字段——`arena T` 已离开视图家族），可自由 `own` 移交、`return`、存入 `*Document`；
3. 析构安全：`Document` 析构按声明逆序——`index`/`root` 是 `TrivialCopy` 16B 值（无析构体、无隐式解引用），`arena` 字段最后析构触发域复位（§2）；复位后残存的胖指针副本若被解引用，由存活标志兜底 panic——**内存安全不依赖字段析构序的正确使用**；
4. 代价：每次解引用一次存活读（可静态消除处免除，§4.3）。

---

## 6. 引用规则（按第三轮重写）（L0）

> **本节验证状态**：按第三轮第 13 条重写（同域豁免动机吸收）；`^T` 字段存储场景 🔬 登记评审点（附录第 7 条）；对端 core/00 §4.1 矩阵与 core/03 §3.1 标注由主线承载。

### 6.1 `arena T` 的被持有（谁可存 arena 胖指针）

第三轮后一律**合法**（`TrivialCopy` 16B 值，自由存储），有效性统一由运行期校验兜底：

| 引用者 | 裁定 | 语义 |
| :--- | :-: | :--- |
| 栈绑定 / struct 字段 / 容器元素 | ✅ | 自由存储；解引用走 §4.1 存活校验 |
| `*U` 原生堆对象字段 | ✅ | 同上；宿主 `*U` 可能比域长寿——失效访问 panic |
| **`^U` 托管对象字段** | ✅ 🔬 | 允许，解引用走运行期校验；**评审点（附录第 7 条）**：`arena T` 字段是否进 `trace_fn`（`ctrl`/`obj` 均非托管指针，预判不进）；域复位早于 GC 对象死亡时的失效窗口语义 |
| 错误载荷 | ✅ | `TrivialCopy` 16B，随 `own` 冒泡；捕获方解引用走运行期校验 |
| 同一/其他 arena 的对象字段 | ✅ | arena 内互指天然合法（第三轮第 13 条：同域豁免**动机消失**——`arena T` 非视图，`E0203` 不适用于它；core/03 §3.1 豁免条款原则保留、对端由主线标注） |
| `static` / `@tls static` | ❌ | `E0704` 分流不变：域私有 `!Send`（§7），全局 `static` 限常量或 `Shared` |

### 6.2 arena 对象字段的持有（存入域内对象的内容）

| 被引用者 | 裁定 | 机制与理由 |
| :--- | :-: | :--- |
| 栈值 `T`（内联字段） | ✅ | 随域复位批量死亡；`NeedsDrop(T)` 经 `cleanup_head`（§3.1） |
| `*U` | ✅ | 域复位经 `cleanup_head` 逆序级联释放；`E0213` 约束不变 |
| `String` / `Vec` | ✅ | `cleanup_head` 元素析构 / §8.2 三级扩容协议 |
| `arena U`（同域或他域） | ✅ | 胖指针值存储；失效由解引用校验兜底（跨域先序律静态禁令已废止，§0.3） |
| 视图（`str` / `[]T`） | 寿命比较 | 视图公理对视图本身不变（core/03 §3）：源比域长寿则合法，否则 `E0203` |
| `^U` | ✅ | `gc_trace_head` 追踪链（§8.1） |
| `Handle<T>` | ✅ | `TrivialCopy`；借阅计数与域复位交互 🔬（附录第 2 条） |

### 6.3 视图元素容器承载（core/03 §1.3 联动不变）

`arena T` 离开 `IsView` 家族**不影响**视图元素容器的回归路径：core/03 §1.3 的"元素为视图 → 容器整体传染为视图 + Origin 并集传播"规则中，arena 的角色是**底层缓冲承载者**（如 `fn split(mut a: BumpArena, s: str) -> Vec<str>` 的 `Vec` 缓冲分配在 arena 内、随域复位批量回收），与 `arena T` 胖指针正交。`stack.alloc` 切片的补充场景见 [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md)。

### 6.4 范畴事实（不变）

`arena T` 无 `own` 形态（`TrivialCopy` 值，`own` 无意义）；跨域迁移须显式构造（新分配 + 逐字段拷贝，API 归 [`./06_domain_boundary.md`](./06_domain_boundary.md)）。

---

## 7. 线程亲和：域私有 `!Send`（L0，三轮不变）

> **本节验证状态**：誊写自 core/00 §7.1（2026-10-22 落锤；第三轮第 14 条重申不变）；纤程迁移交互 🔬（附录第 10 条）。

- **落锤条款（core/00 §7.1）**：托管堆域、`Handle` 池、**Arena 均 `!Send`**——计数非原子、池/域绑定线程；`arena T` 胖指针（含域私有 `ctrl`）、`BumpArena` 句柄一律不得跨线程；
- **非原子性依据（第三轮后加强）**：域级借阅计数 `borrow_count` 为普通非原子指令（§4.2），与 `root_rc` 同款前提——跨线程发送即踩穿线程私有不变量；
- **纤程迁移交互 🔬（附录第 10 条）**：`mut arena: BumpArena` 与胖指针跨 `.await`、纤程在 `StrandSerial` 域内迁移时与 next/02 `E0706` 族条款的覆盖关系，留待评审。

---

## 8. 与托管堆的衔接（L0）

> **本节验证状态**：誊写自 next/03 §3.2 第 3 条 + 旧卷 §5.2（保留不动）；计数豁免完备性 🔬（附录第 1 条）；Spill 细节 🔬（附录第 11 条）。

### 8.1 arena 内 `GcTrace` 对象的追踪链

- **登记**：arena 内分配 `GcTrace(T)` 对象/容器时，域内碰撞分配 `JnArenaGcTraceNode` 挂入控制块 `gc_trace_head`；控制块内嵌 `JnGcCompositeRoot` 链入当前域 `composite_roots`（首次挂载注册一次），`trace_fn` 穿透全链；
- **堆内边语义**：arena 内 `^U` 槽位统一存零 `root_rc` 的 8B 裸指针（next/03 §3.2）；写入经 `jn_gc_write_barrier` 维护 `HEAP_STATE`（next/03 §4.2）；
- **复位切断**：第 ① 步摘除 `__gc_root` 并置 `gc_trace_head = NULL`（§2），孤立子节点留待下次 GC——**回拨时不做逐元素 `HEAP_UNIQUE` 级联遍历**（豁免完备性论证 🔬，附录第 1 条）；
- **跨堆环破除**：`^A` 与 arena 内对象互指的环经显式工作栈 `MarkStack` 穿透（next/03 §7 规则 2），严禁 C 栈递归；
- **`^U` 对象持 `arena T` 字段**的反向边：见 §6.1 评审点 🔬（附录第 7 条）。

### 8.2 arena 变长容器三级扩容与 Spill 降级协议（誊写保留）

1. **初始同源分配**：容器头与初始 `RawBuf` 域内碰撞分配（`is_spilled = false`），0 全局堆 `malloc`；元素级挂钩按双链静态选择（§3.1）；
2. **尾端原地零拷贝扩容**：`buf.ptr + old_bytes == bump_ptr` 且空间充足时直接后推 `bump_ptr`（命中率为目标值，待实测）；
3. **受阻/满载 Spill 降级**：降级至全局独占堆，首次降级在域内分配地址恒定的 `JnArenaCleanupNode` 挂入 `cleanup_head`；域复位第 ② 步 `free(heap_data_ptr)`；
4. **提前 `drop` 幂等摘除**：见 §2。

### 8.3 `in_finalizer` 守卫

域复位第 ② 步全程处于当前域 `in_finalizer` 守卫内（next/03 §6.1），与 `E0213` 编译期半构成双防线。

---

## 9. 防线汇总：运行期轨 + 静态轨（L0）

> **本节验证状态**：按第三轮重排为运行期轨（主）与静态轨（优化 + 誊写保留条款）。

### 9.1 运行期轨（正确性承接，第三轮第 9/12 条）

| 机制 | 内容 | 诊断纪律 |
| :--- | :--- | :--- |
| 存活校验 | 解引用读控制块 `alive`；失效 = abort 级 panic | 继承 next/05：逻辑点位、不用裸地址、不可 `catch`、诊断非安全网、逻辑正确性归用户 |
| 域级借阅计数 | RefCell 式读者/写者（正数 / -1），冲突 panic；粒度 = 整域（🔬 附录第 6 条） | 同上 |
| 物理回收延迟 | 控制块延迟到域/进程拆解，staleness 检测永不读已释放内存 | 结构性质（§3.2） |

### 9.2 静态轨（优化 + 保留条款）

| 规则 | 地位 | 出处 |
| :--- | :--- | :--- |
| Origin/逃逸分析 | **检查消除优化**（正确性零承担），🔬 待实测 | 第三轮第 11 条（§4.3） |
| `E0213`（arena 投影） | 保留：禁阻塞/`AllocGC` 副作用 `drop` 驻留 Arena | 旧卷 §5.2 / core/02（誊写） |
| 域私有 `!Send`（`E0704` 同族） | 保留：`arena T`、`BumpArena` 禁跨线程 | core/00 §7.1 + 第三轮第 14 条 |
| 视图公理（`E0203`/`E0207`/`E0202`） | 对视图本身不变；**不适用于 `arena T`**（非视图） | core/03 §3；第三轮第 13 条 |

---

## 附录：待拍板清单（🔬 汇总，2026-10-23 第三轮后复审）

> 全部条目指回 [`mvp/specs/core/00_memory_model.md`](../../mvp/specs/core/00_memory_model.md) 附录 B **第 3 条**；条目 2 联动**第 8 条**（Handle 裁定点）；条目 3 联动**第 1 条**（跨域迁移，06 卷）。本卷不拍板其中任何一项。

### A. 已由 2026-10-23 三轮裁定解决（登记备查，不再待拍板）

| 旧条目 | 解决方式 |
| :--- | :--- |
| **头号对抗场景：引用可拷贝时 `mut` 借阅词法互斥判定边界**（第二轮登记） | **第三轮第 12 条解决**：词法互斥失效由运行期域级借阅计数接管（§4.2）；静态互斥仅存于检查消除优化（§4.3） |
| 第二轮第 8 条"`arena T` 归 `IsView` 家族" | 第三轮第 8 条 supersede：16B 胖指针，离开视图家族（§0.1） |
| 先序律 / `E0209_ARENA_PTR_ESCAPE` / `E0202_ARENA_INVALIDATION` 的立法必要性 | 第三轮：静态禁令整体废止，运行期校验接管（§0.3）；消解 |
| `arena(a)` 签名溯源标注形态（第二轮 🔬） | 第三轮后 `arena T` 是值非视图，无需溯源标注（§4.4）；消解 |
| 自引用 struct 的 `IsView` 传染误杀 / Origin 根坍缩冻结过度 | 第三轮动因本身：胖指针路径下整类消失（§5） |
| core/00 §4.1 矩阵"视图 ❌"格与同域豁免的表述边界 | 第三轮第 13 条：豁免动机消失，对端标注为文书工作（主线） |
| 旧稿：反向持有关系（`^T` 字段/错误载荷持 arena 引用） | 第三轮后一律 ✅ + 运行期校验（§6.1）；`^U` 字段场景的运行期语义细化转为评审点（第 7 条 🔬） |
| 旧稿：local 轨双轨、`E0209_LOCAL_ARENA_ESCAPE` 立法 | 第二轮第 6 条：随概念蒸发消解；机制 🔬 在 07 卷 |

### B. 待拍板（🔬 存续 + 第三轮新增）

| # | 位置 | 待拍板项 |
| :---: | :--- | :--- |
| 1 | §8.1 | **逐对象计数豁免的完备性论证**（存续）：域复位跳过逐元素 `HEAP_UNIQUE` 级联的完备性——"摘根后域内 `^U` 槽位不再被任何存活路径读取"（含 `weak ^U` 升级窗口），指向 core/00 附录 B 第 3 条 |
| 2 | §6.2 | **与 `Handle` 借阅计数通道的交互**（存续）：`Handle<T>` 字段入域时域复位与未决借阅的处置；arena 域级计数与 `Handle` 池计数双通道并存时的嵌套使用纪律，指向 core/00 附录 B 第 3/8 条 |
| 3 | §6.4 | **跨域迁移 API 形态**（存续）：归 [`./06_domain_boundary.md`](./06_domain_boundary.md)，指向 core/00 附录 B 第 1/3 条 |
| 4 | §1.3 | **分配 API 表面形态**（存续，范围缩小）：`arena.alloc(T{...})` 方法形态等待命名提案批量拍板（溯源标注子项已消解） |
| 5 | §4.3 | **检查消除实测**（第三轮新增）：静态 Origin 分析作为优化的消除率、无误消除论证、与 core/03 Origin 演算的复用度——目标值待实测，指向 core/00 附录 B 第 3 条 |
| 6 | §4.2 | **借阅计数粒度**（第三轮新增）：域级（建议起步）vs 逐对象侧表；粗粒度误伤率（无关对象读写互相排斥）的 dry-run 评估，指向 core/00 附录 B 第 3 条 |
| 7 | §6.1 | **`arena T` 存入 `^U` 托管对象字段的评审点**（第三轮新增）：`arena T` 字段是否进 `trace_fn`（预判不进——`ctrl`/`obj` 均非托管指针）；域复位早于 GC 对象死亡时失效窗口的语义与 dry-run 场景，指向 core/00 附录 B 第 3 条 |
| 8 | §3.2 | **控制块回收时机边界**（第三轮新增）：域/进程拆解的精确时点；长驻进程（反复创建销毁 arena 的服务）控制块残留上界与是否需代际复用表，指向 core/00 附录 B 第 3 条 |
| 9 | §3.1 | **`BumpArena` 底层块管理细节**（存续）：块链表增长策略、固定容量 vs 可增长、OOM 处置，指向 core/00 附录 B 第 3 条 |
| 10 | §7 | **跨 `.await` 纤程迁移处置**（存续）：胖指针/`mut arena` 借阅与 `E0706` 族条款覆盖关系，指向 core/00 附录 B 第 3 条 |
| 11 | §8.2 | **Spill 触发判定精确形态**（存续）：尾端判定误 Spill 率与 `is_spilled` 粘性，待原型实测，指向 core/00 附录 B 第 3 条 |
| 12 | 页首 / §0.1 第 7 条 | **记号更名 `arena T` 批量拍板追认**（存续）：随命名提案整体拍板，指向 [`../../../plan/naming_unification_proposal.md`](../../../plan/naming_unification_proposal.md) |

### C. 迁至 07 卷的 🔬（本卷留指针，不变）

| 条目 | 去向 |
| :--- | :--- |
| 帧容量预算数值 | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 附录第 2 条 |
| `NeedsDrop` 元素帧出口逆序逐元素析构织入义务 | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 附录第 4 条 |
| `stack.alloc` 定名 / 错误通道 / 跨 `.await` 论证 | [`./07_stack_dynamic_alloc.md`](./07_stack_dynamic_alloc.md) 附录第 1/3/5 条 |

---

[^handles]: **原设计**：旧卷 §5.2"词法栈/Arena/`static` 直接持有 `^B` 时持有全局托管句柄池根句柄"。**改写理由**：用户已裁定放弃句柄/裸指针双表示（next/03 §0.1 第 2 条），统一 8B 裸指针 + 影子帧 + 对象头 `root_rc`；本卷凡涉 `^U` 槽位一律按 next/03 现行表示陈述。
