# Jenny 语言对象内存域选型与最佳实践指南（Memory Domains Best Practices Guide）

> **定位**：面向人类工程师与 AI Coding Agents 的 Jenny 内存域架构选型手册。帮助开发者在面对具体业务与系统场景时，精准选择最匹配的存储类别（Memory Domain），写出零悬垂、低开销、高可维护性的地道 Jenny 代码。
> **状态**：已对齐 2026-11-28 现行语法与阶段 `S2` 已拍板提案（`P-20` 主弱柄分离、`P-25` 显式视图转换、`P-28` 显式 `*` 解引用、`P-33` `NonView`/`Boxable`/`ArenaStorable`、`P-35` 无品牌 Arena 与 `@safe` 运行期校验直访、`P-04` `gc_policy`）。涉及 `v0.3`/`v0.4` 的特性（如 `HashMap`、`shared`、`FiberLocal`、`@tls`、`@repr(C)`、`P-21 丙` Arena 跨线程移交）在文中明确标注所属阶段。现行规则以规范卷为准，本指南不改变语言规则；下文的比例和性能描述均为目标值（待实测）。
> **规范依据**：
> - [`docs/design/specs/core/00_memory_model.md`](../specs/reference/06_memory_model_and_axioms.md)（L0 内存模型总纲与公理 `A1`–`A16`）
> - [`docs/design/specs/core/02_ownership_and_borrowing.md`](../specs/reference/08_ownership_and_borrowing.md)（参数三态、显式 `*` 解引用与 `drop` 语句）
> - [`docs/design/specs/core/05_storage_classes.md`](../specs/reference/07_storage_classes.md)（九类存储与两类槽的定义语义卡片）
> - [`docs/design/specs/next/02_concurrency_and_fiber.md`](../specs/candidate/01_concurrency_and_fiber.md) ～ [`07_stack_dynamic_alloc.md`](../specs/reference/10_stack_dynamic_alloc.md)（各扩展存储域专卷）
> - [`docs/design/archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md`](../archive/v0.2-working-specs/proposals/handle_unique_ownership_and_weak_split_proposal.md)（`P-20`：`handle(own) T` 唯一主柄与 `handle T` 弱柄分离）
> - [`docs/design/archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md`](../archive/v0.2-working-specs/proposals/brandless_arena_and_safe_direct_access_proposal.md)（`P-35`：废除 Arena 品牌系统与 `@safe` 运行期校验直访）

---

## 1. 核心理念：按“死亡确定性谱系”渐进选型

与强制要求全局垃圾回收（Go / Java / C#）或强制要求全静态生命周期标注（Rust `&'a T`）的语言不同，Jenny 将内存管理设计为一条**“从左到右：死亡确定性递减、拓扑灵活性递增、运行期成本按需递增”**的谱系（[`core/00 §1`](../specs/reference/06_memory_model_and_axioms.md)）：

```
[最左端：默认首选，静态检查] ------------------------------------> [最右端：按需显式 Opt-in，运行期见证]

 栈值 / 视图 ([]T, str)  -->  独占堆树 (heap T, Vec<T>)  -->  批量同寿域 (arena T)  -->  主从世代句柄 (handle)  -->  多主托管堆 (gc T)  -->  跨线程同步 (shared)
 • 零分配或帧碰撞              • 唯一所有者 RAII             • O(1) 碰撞分配           • handle(own) 唯一主柄     • 多强引用计数 RC        • 原子 RC + 互斥锁
 • 编译期 σ + Origin 溯源      • 出作用域自动 drop           • 整域一次性释放          • handle 8B 弱引用随便传   • KA/KB 隐式守卫         • Send + Sync 跨线程
 • 0 运行期检查开销            • 可跨线程转移 (Send)         • .get()? 校验 / @safe 直访 • borrow T 运行期读写锁    • 环路后备收集 / rc_only • 故障写锁中毒保护
```

### 选型分层（比例为目标值，待实测）

1. **80% 的代码**：只需使用 **栈值（`struct`/`enum`/`[N]T`）+ 切片视图（`[]T`/`str`）+ 独占容器/堆盒（`Vec<T>`/`String`/`heap T`）**。编译期静态保证安全，零引用计数、零运行期借用锁开销，且天然支持跨线程转移（`Send`）。
2. **15% 的复杂拓扑代码（同阶段批处理、ECS/会话池、双向树/图回边）**：根据**“能否指出唯一生命周期主人”**与**“是否同生共死”**，在 **`BumpArena`（`arena T`）**、**句柄（`handle(own) T` + `handle T`）** 和 **定容槽（`SlotBuf<T>`）** 中三选一。
3. **5% 的多主共享或跨线程并发代码**：仅当确实不存在单一所有者时使用 **`gc T`**（单域内多主共享），仅当需要跨 OS 线程共享同一份数据时使用 **`shared T` / `shared(mode) T`**（`v0.4`）。

---

## 2. 一图速查：内存域选型决策树

当你准备定义一个数据结构或分配一个对象时，按以下决策树自上而下回答问题即可锁定最佳内存域：

```mermaid
flowchart TD
    Start(["需要存储/引用一个对象 T"]) --> Q_FFI{"1. 是否直接跨越 C FFI 边界？"}
    Q_FFI -- "是（C 结构体/外源指针，v0.3）" --> Use_FFI["• 值布局：@repr(C) struct\n• 外源指针：raw T / raw(mut) T\n(受 mask [Unsafe] 与 uncheck(ffi) 约束)"]

    Q_FFI -- "否（Jenny 原生对象）" --> Q_Thread{"2. 是否需要跨 OS 线程共享访问？"}
    Q_Thread -- "是（多核并行/跨线程共享，v0.4）" --> Q_ThreadMode{"跨线程访问模式？"}
    Q_ThreadMode -- "移交独占所有权" --> Use_HeapSend["heap T / Vec<T>\n(满足 Send，own 零拷贝跨线程投递)"]
    Q_ThreadMode -- "多线程只读共享" --> Use_SharedRO["shared T\n(规范形省略 readonly；原子 RC，零锁并发读)"]
    Q_ThreadMode -- "多线程互斥读写" --> Use_SharedLock["shared(mutex | rwlock | atomic) T\n或 AtomicHeap<T> / AtomicShared<T>"]

    Q_Thread -- "否（单线程 / 单并发域内）" --> Q_Topo{"3. 对象的引用拓扑是什么？"}
    Q_Topo -- "树形 / 单一所有者\n(临时借用不逃逸出调用链)" --> Q_StackOrHeap{"大小固定且随栈帧结束？"}
    Q_StackOrHeap -- "是" --> Use_Stack["栈内联值 (val/var) / [N]T\n或运行期定长缓冲 new stack [n]T"]
    Q_StackOrHeap -- "否（动态生命周期/递归类型/大对象）" --> Use_Heap["heap T / Vec<T> / HashMap<K, V>\n(唯一所有权，RAII 自动析构)"]

    Q_Topo -- "非树形：存在多处交叉引用、\n图回边、副索引或回调持有" --> Q_Phase{"4. 这批对象是否同生共死\n且元素无需单独析构？"}
    Q_Phase -- "是（如编译器 AST、单次请求、单帧数据）" --> Use_Arena["BumpArena + arena T / arena(mut) T\n(无品牌，O(1) 分配，整域一次性释放)"]

    Q_Phase -- "否（对象需在运行期逐个独立创建与销毁）" --> Q_SingleOwner{"5. 能否指出唯一的生命周期所有者？\n(如主表持有寿命，其余位置仅为引用)"}
    Q_SingleOwner -- "能（1 处管寿命 + N 处观察/引用）" --> Use_Handle["主柄 handle(own) T + 弱柄 handle T\n(主柄出作用域自动析构，弱柄 8B 世代校验)\n*若纯整数下标定容池也可用 SlotBuf<T>*"]
    Q_SingleOwner -- "不能（多处平等共同延长对象寿命）" --> Use_GC["gc T + gc(weak) T\n(域内精确 RC + KA/KB 守卫；\n无环图推荐 gc_policy = 'rc_only')"]
```

---

## 3. 全内存域横向对比总表

| 内存域 / 类型 | 指针/手柄大小 (64位) | 所有权分类 | 谁负责销毁？ | 访问方式与运行期开销 | 允许交叉引用 / 环？ | 允许内部含 `NeedsDrop` (如 `Vec`/`String`)？ | 跨线程 (`Send` / `Sync`) | 最佳适用场景 |
| :--- | :---: | :---: | :--- | :--- | :---: | :---: | :---: | :--- |
| **栈值 / `[N]T`** | 内联 | 随字段归纳 | 词法作用域出口自动 LIFO 析构 | 直接访问，**0 开销** | ❌ | ✅ | 随字段 | 局部状态、小型值对象、定长缓冲 |
| **`new stack [n]T`** | `16B` (`[]T` 视图) | `IsView` (`Origin={LocalFrame}`) | 函数退出或循环回边自动回拨帧栈 | 直接切片访问（`var`/`mut` 支持 `buf[i] = v` 原位写），边界检查可经 `uncheck` 消除 | ❌ | ❌（须平凡非视图 `E0310`） | ❌ | 运行期长度已知的临时数组（替代 `alloca` / 小型 `Vec`） |
| **`heap T`** | `8B`（`heap? T` 同为 `8B`） | `UniqueMove ∧ NeedsDrop` | 唯一绑定离开作用域或 `drop p` 自动析构 | 接收者 `p.m()` 自动脱壳一层，传 `: T` 形参显式写 `*p`；**0 引用计数、0 借用锁** | ❌（纯树形） | ✅ | ✅（当 `T: Send`） | 递归数据结构（链表/AST 树）、大对象装箱、跨函数/跨线程转移独占资源 |
| **`SlotBuf<T>`** | 容器 `24B`；索引 `isize` | 容器 `UniqueMove` | `buf.take(idx)` 取出或容器析构时批量销毁占满槽 | 经 `put(own x)` / `take(idx)` / `is_occupied(idx)` 操作 | ✅（整数下标可任意存） | ✅（`T: NonView`） | ✅（当 `T: Send`） | 固定容量对象槽、环形队列底座、不希望引入句柄表间接层的紧凑池 |
| **`BumpArena` + `arena T` / `arena(mut) T`** *(P-35)* | `16B` (`{idx, gen, obj}`；`arena str`/`arena []T` `24B`) | `TrivialCopy`（内建 `null`） | **`BumpArena` 析构或 `drop a` 时整域一次性释放**（单个对象无析构） | 默认调 `.get()?` / `.get_mut()?` / `.set()`（`! ArenaError`，持 `KR`/侧表计数）；`@safe("...")` 下允许运行期校验直访 `*p` / `p.f` / `p.m()` | ✅（`arena T` 可随意互指） | ❌（须满足 `ArenaStorable` `E0327`） | 现行 ❌（`DomainBound`）<br>*(提案 `P-21 丙` 拟在阶段 3 支持静态路径 `own` 移交 `Send`)* | 编译器 AST/IR、协议解析树、单次请求上下文、阶段性批量图构建 |
| **`handle(own) T` + `handle T`** *(P-20)* | 均为 `8B` (`{idx: u32, gen: u32}`) | 主柄 `UniqueMove ∧ NeedsDrop`<br>弱柄 `TrivialCopy`（内建 `null`） | **主柄 `handle(own) T` 析构时自动失效槽位（`gen++`）并销毁 `T`** | 句柄不自动脱壳（`E0339`），调 `.get()?` / `.get_mut()?` 校验 `gen` 并加读写锁，返回 `borrow T` / `borrow(mut) T` guard | ✅（弱柄 `handle T` 可任意拷贝、回指、进副索引） | ✅（除 `TreeOnly` 外满足 `Boxable` 的类型） | ❌（`DomainBound`） | 游戏 ECS 实体、网络会话/连接池、双向链表 LRU、UI 节点树、事件回调目标 |
| **`gc T` + `gc(weak) T`** | 强引用 `8B` 指针（可空 `gc? T`）<br>弱引用 `8B {entry_idx, gen}`（内建 `null`） | 强引用 `SharedValue`<br>弱引用 `TrivialCopy` | 最后一个 `gc T` 强引用消失时立即析构（不可达环由后备追踪回收） | 直接字段/方法访问，编译器自动织入 `KA`（保活）与 `KB`（对象级读写独占检查） | ✅（强+弱无环，或强引用环由后备 GC 回收） | ✅（但含 `gc` 的类型禁自定义 `drop` 钩子 `E0213`） | ❌（`DomainBound`） | 多所有者共享图、复杂闭包共享环境、事先无法指定单一生命周期主人的模型 |
| **`shared T` / `shared(mode) T`** *(v0.4)* | `8B` 指针 | `SharedValue` | 最后一个跨线程强引用消失时原子析构 | 默认 `shared T`（只读规范形）直接读；`mutex`/`rwlock` 加锁访问；`atomic` 原子操作 | ✅（配合 `shared(..., weak) T`） | ✅（要求 `T: Send`） | ✅（`Send ∧ Sync`） | 全局静态状态（`static`）、跨线程共享缓存、多线程任务队列与工作池共享配置 |
| **`raw T` / `@repr(C)`** *(v0.3)* | `8B` 裸地址 | `TrivialCopy` | C 侧外部约定（Jenny 绝不自动释放） | 必须在 `mask [Unsafe]` / `uncheck(ffi)` 内解引用或桥接 | 外部自定义 | ❌（`@repr(C)` 仅限 `FfiSafe` 平凡值） | ❌（默认禁跨线程） | C/C++ 库绑定、操作系统内核/驱动 API 交互、硬件寄存器映射 |

---

## 4. 十大典型应用场景选型与代码范式

### 场景 1：常规业务数据、递归树结构与独占资源 $\longrightarrow$ 首选 `栈值 + heap T + Vec<T>`

**适用特征**：
- 数据所有权层次分明（父节点拥有子节点，容器拥有元素）；
- 临时访问只需通过函数默认只读借用形参（`fn process(node: Node)`）或可变借用形参（`fn update(mut node: Node)`）向下传递，不需要把借用长期存进另一个不相关的结构体里。

**为什么选它**：
- **零运行期税**：既没有 `gc` 的引用计数与 `KA`/`KB` 检查，也没有 `handle` 的句柄表查找与 `get()?` 错误处理；
- **并发友好**：只要字段满足 `Send`，整棵树可以直接通过 `own` 零拷贝发送给另一个线程（`v0.4` `SyncContext.spawn` 或 `WorkPool.spawn_parallel`）。

```jenny
// 典型递归树（如表达式树）：用 heap T 断开递归大小无穷，用 Vec<T> 存子节点列表
pub enum Expr {
    Literal(i64),
    Binary { op: char, left: heap Expr, right: heap Expr },
    Call { name: String, args: Vec<Expr> }
}

pub fn eval(e: Expr) -> i64 {
    // 注意：match 臂分隔符为 `->`；left/right 是借用绑定（heap Expr），传给 `: Expr` 须显式写 `*left`（P-28）
    return match e {
        Expr.Literal(n) -> n
        Expr.Binary { op, left, right } -> {
            val l: i64 = eval(*left)
            val r: i64 = eval(*right)
            if op == '+' { l + r } else { l - r }
        }
        Expr.Call { name, args } -> args.len().as<i64>()
    }
} // 树根离开作用域时，所有 heap Expr 与 Vec<Expr> 自动级联释放
```

---

### 场景 2：分阶段批处理、编译器 AST/IR、单次请求上下文 $\longrightarrow$ 首选 `BumpArena + arena T / arena(mut) T`

**适用特征**：
- 在一个明确的处理阶段内（例如：解析一个源码文件生成 AST、处理一次 HTTP 请求、渲染一帧画面），需要**高频创建成千上万个小对象**，且对象之间存在复杂的交叉指针（如父子互指、CFG 块前驱后继互指）；
- 阶段结束时，这批对象**全部作废，无需逐个单独释放**；
- 节点内部只包含数值、布尔、枚举、`arena str`、`arena U`、`arena []U` 或弱句柄 `handle U`（满足内建自动标记 `ArenaStorable`，不持有 `Vec`/`String`/`heap`/`handle(own)` 等需独立析构的资源，`E0327`）。

**为什么选它**：
- **零生命周期品牌负担（`P-35`）**：Jenny 彻底废除了 `<'a>` 品牌染色（写出 `'a` 直接报 `E0105`），结构体无需带生命周期形参；`arena` 族胖指针自带内建 `null`（无需也禁止叠加 `?`，写 `arena? T` 报 `E0331`）；
- **分配与释放极快**：分配只是移动 Arena 游标（$O(1)$ 指针碰撞），`BumpArena` 离开作用域或执行 `drop a` 时一次性释放整块内存，跳过逐对象析构；
- **默认安全受检 + `@safe` 性能直访双轨**：普通业务代码调用 `p.get()?` / `p.set(v)?`（返回 `! ArenaError`）；在明确知晓 `BumpArena` 存活的热路径上，附着 `@safe("理由")` 即可直接 `root.field` 读写字段而不引入 `! ArenaError` 错误传染（运行期仍校验代际与借用冲突，失效触发 `ARENA_STALE_ACCESS`）。

```jenny
pub struct AstNode {
    pub kind: i32
    pub text: arena str
    pub parent: arena(mut) AstNode              // 内建 null，允许父子互指与后续 Pass 回填
    pub children: arena []arena(mut) AstNode    // Arena 切片胖指针（满足 ArenaStorable）
    pub inferred_type: i32
}

@safe("arena a outlives all direct node accesses within compile_pass")
pub fn compile_pass(source: str) -> i32 {
    val a: BumpArena = BumpArena.new(65536)     // 分配操作对 a 均为只读借用

    val tok: arena str = a.alloc_str(source)
    val leaf: arena(mut) AstNode = new arena(a) AstNode {
        kind: 2,
        text: tok,
        parent: null,
        children: null,
        inferred_type: 0
    }
    val kids_arr = [1]arena(mut) AstNode { leaf }
    val root: arena(mut) AstNode = new arena(a) AstNode {
        kind: 1,
        text: tok,
        parent: null,
        children: a.alloc_slice(kids_arr.as_slice()),
        inferred_type: 0
    }

    // 在 @safe 标注覆盖下，可直接读写 arena(mut) 节点字段（无品牌亦无 ! ArenaError 传染）
    leaf.parent = root
    root.inferred_type = 41
    return root.kind + root.inferred_type
} // <- 函数退出：a 析构，整块 Arena 内存一次性归还！
```

---

### 场景 3：游戏 ECS 实体、网络会话池、带副索引的缓存与回调 $\longrightarrow$ 首选 `handle(own) T + handle T`

**适用特征**：
- 对象需要在运行期**随时单个创建、随时单个销毁**（不能像 Arena 那样等整个阶段结束才一起释放）；
- 对象的生命周期由**唯一的主表/管理器**掌控，但同时有**多处外部组件**（如副索引表、双向链表前后驱、定时器回调、UI 选中态、队友引用）需要持有指向该对象的引用；
- 当对象被主表销毁后，外部持有的陈旧引用不能造成悬垂指针（UAF），而应安全获知“目标已失效”。

**为什么选它（对比 `gc T` 与 `heap T`）**：
- `heap T` 不允许副索引或双向链表持有别名引用；
- 若用 `gc T`，副索引和定时器回调如果持有强引用 `gc Session`，会导致会话关闭后仍然因为副索引未清理而**内存泄漏（对象无法及时销毁）**；
- 使用 **`handle(own) T`（主表唯一持有，经 `new handle T { ... }` 创建）+ `handle T`（外部持有的 `8B` 弱句柄，经 `owner.weak()` 派生）**：
  1. 主表移除并销毁 `handle(own) Entity` 时，**自动推进槽位 `gen++` 并析构释放 `Entity`**（若有存活 guard 则 `Deferred` 延迟至最后一个 guard 归还）；
  2. 外部手里的 `handle Entity`（`8B TrivialCopy`，内建 `null`）在下次调用 `.get()` 时自动检出 `gen` 失配，按 C15 将自身规范化为 `null` 并返回 `HandleError.Invalid`！

```jenny
pub struct Entity {
    pub id: u64
    pub hp: i32
    pub target: handle Entity    // 指向攻击目标的弱句柄（8B TrivialCopy，内建 null）
}

pub struct World {
    // 主实体表持有唯一所有权主柄 handle(own) Entity（v0.3 起亦可用 HashMap<u64, handle(own) Entity>）
    pub entities: Vec<handle(own) Entity>
    // 墓碑队列：存放处于回调借用期内请求销毁的实体主柄，在帧末统一清空
    pub graveyard: Vec<handle(own) Entity>
}

impl World {
    pub fn spawn(mut self, id: u64, hp: i32) -> handle Entity {
        val owner = new handle Entity { id: id, hp: hp, target: null }
        val weak_ref: handle Entity = owner.weak()
        self.entities.push(own owner)
        return weak_ref
    }

    pub fn kill_at(mut self, idx: isize) -> void {
        guard idx >= 0 && idx < self.entities.len() else { return }
        val owner: handle(own) Entity = self.entities.remove(idx)
        if owner.is_borrowed() {
            self.graveyard.push(own owner)
        } else {
            drop owner // 无人借用，当场触发析构与 gen++！
        }
    }

    pub fn attack(self, attacker: handle Entity) -> void ! HandleError {
        val a_guard: borrow Entity = attacker.get()?
        val target_handle: handle Entity = a_guard.target
        drop a_guard // 读完攻击者后立即用 drop 语句释放锁（Jenny 无独立裸 `{ ... }` 块语句）

        // C15 规范化判等：防自指借用冲突，且已销毁句柄与 null 比较恒为 true
        if attacker == target_handle || target_handle == null {
            return
        }

        var t_guard: borrow(mut) Entity = target_handle.get_mut()?
        t_guard.hp -= 10
    }
}
```

> **💡 使用 `handle` / `borrow` 的两条核心铁律**：
> 1. **短借快还（Short-lived Guards）**：`h.get()?` / `h.get_mut()?` 返回的 `borrow T` guard 持有运行期读写锁。不要带着活跃 guard 调用可能反过来修改或销毁同一对象的复杂函数——读完局部数据后立即执行 **`drop g`** 提前释放锁（注意：Jenny 语法中没有独立的裸 `{ ... }` 语句块，也不要写成函数调用 `drop(g)` `E0111`），或直接写单行位置调用 `target_handle.get_mut()?.hp -= 10`。
> 2. **C15 `w != null` 判活细则**：在 C15 观测规范化下，**已销毁的弱柄与 `null` 判等结果为 `true`**（`arena` 胖指针与 `gc(weak) T` 同理）。因此 `w != null` 测的是“目标当前仍存活”，而非“字段是否曾被赋值”；若业务需区分“从未设置可选引用”与“引用目标已被销毁（应报错 `HandleError.Invalid`）”，请外包一层枚举（如 `Link.None` / `Link.To(handle Entity)`）或配布尔标记，不要用 `if w != null` 跳过 `.get()?`。

---

### 场景 4：带父指针的双向树（DOM 树 / UI 组件树 / 场景图） $\longrightarrow$ 两种标准架构

在 UI 组件树或 DOM 树中，父节点拥有子节点列表 `children`，同时每个子节点又需要 `parent` 指针指回父节点。在 Jenny 中有两种正交解法，按**是否需要确定性析构钩子（`drop`）**选择：

#### 方案 A：基于 `handle(own) Node` + `handle Node`（推荐：支持自定义 `drop` 钩子、零 GC）

- **结构**：父节点持有 `children: Vec<handle(own) Node>`，子节点持有 `parent: handle Node`（弱句柄）；
- **优势**：
  1. 严格树形所有权：删除任意子树根 `handle(own) Node`，整棵子树自顶向下**立即确定性级联析构**；
  2. 节点类型**允许携带自定义 `drop` 钩子**（如释放 GPU 纹理、关闭系统句柄，而 `gc` 类型受 `E0213` 限制不可定义用户 `drop` 钩子）。

#### 方案 B：基于 `gc Node` + `gc(weak) Node`（适合纯内存共享图，配合 `gc_policy = "rc_only"`）

- **结构**：父节点持有 `children: Vec<gc Node>`，子节点持有 `parent: gc(weak) Node`（经 `node.weak()` 派生，内建 `null`）；
- **优势**：读取字段时无需显式写 `.get()?` 解包 `borrow` guard（编译器自动织入 `KA`/`KB` 隐式守卫）；因为父强子弱不构成强引用环，在 `Tapestry.toml` `[build]` 中配置 `gc_policy = "rc_only"`（[`P-04`](../archive/v0.2-landed-proposals/gc_acyclic_compile_option_proposal.md)）即可获得**纯引用计数即时回收、发布版零后备追踪器**的运行表现。

---

### 场景 5：无单一主人的多方平等共享对象 $\longrightarrow$ 首选 `gc T` + `gc(weak) T`

**适用特征**：
- 一个对象被多个平级的业务模块、多个异步纤程（`v0.4` 同一并发域内 `spawn_local`）或多个托管闭包（`new gc fn[copy h](...)`）共同持有，**没有任何一方是绝对的“主人”**——谁最后用完，谁负责让对象析构。

**为什么选它**：
- `gc T` 采用域内非原子精确引用计数（`A16`）：只要最后一个强引用消失，对象当场析构；
- 若只读且无可变操作，直接优先考虑不可变共享值（如 `String`）；若需域内可变共享（跨越 `gc` 共享边即具内部写权限，`val g: gc T` 亦可修改字段或调 `mut self`，由运行期 `KB` 把关独占），用 `gc T`。

> **⚠️ `gc T` 避坑指南**：
> 1. **禁止从 `gc T` 对象派生借用视图或擦除为栈接口（`E0215`）**：经 `gc` 路径（含字段位置）不得向外借出 `str` / `[]T` 视图，也不得擦除为栈 `dyn Trait` 或栈 `fn(...)`。需要文本或切片时，拷贝标量/`String` 或在方法内部完成计算。
> 2. **含 `gc` 的类型禁止定义自定义 `drop` 钩子（`E0213`），且禁止消费式拆盒（`E0208` / `E0211`）**：若对象持有外部 OS 资源（文件、Socket）必须在析构时关闭，请用 `heap T` 或 `handle(own) T`，不要放进 `gc T`。

---

### 场景 6：定容量高性能槽位池 $\longrightarrow$ `SlotBuf<T>` vs `handle(own) T` 怎么选？

Jenny 内建了 `SlotBuf<T: NonView>`（[`surface/03 §3`](../specs/reference/05_modules_blueprints_and_stdlib_surface.md)）与 `handle(own) T` / `handle T`（[`next/05`](../specs/reference/12_handle_and_runtime_borrow.md)），两者的分工非常明确：

| 对比维度 | `SlotBuf<T>`（内建定容槽缓冲） | `handle(own) T` + `handle T`（域级统一句柄表） |
| :--- | :--- | :--- |
| **存储布局** | 对象**连续内联**存储在 `SlotBuf<T>` 分配的单块数组内存中（缓存友好） | 每个对象单独分配，句柄表集中存放 `{ptr, gen, type_id, borrow}` |
| **容量特性** | 创建时固定容量 `SlotBuf.new(cap)`，满时以 `SlotPut.Full(x)` 原样交回元素，**永不扩容搬移** | 随需动态增长，空闲表项跨类型复用 |
| **访问与所有权** | 只有 `put(own x)` 放入和 `take(idx)` 移出（**无内置代际号 `gen`、无单槽运行期借用锁**） | 支持主柄管生命周期 + 弱柄凭 `{idx, gen}` 随时借用 `.get()?` / `.get_mut()?` |
| **适用场景** | 底层 I/O 环形缓冲槽、定容量自由链表底座、需要极致内存连续性的底层容器实现 | 业务层实体管理、需要跨组件传递安全弱引用、需要运行期读写借用与 ABA 防护的场景 |

---

### 场景 7：多线程并发与域局部全局状态（`v0.4`） $\longrightarrow$ `shared T` / `shared(mode) T` vs `FiberLocal` / `@tls static`

在 Jenny 中，**默认所有域绑定指针/引用（`gc T`、`handle(own) T`、`handle T`、`arena T`、`raw T`）都是域私有的（`!Send ∧ !Sync`）**，从根源上消除了意外的数据竞争。当在 `v0.4` 需要跨纤程或跨 OS 线程访问状态时：

1. **只在同一并发域（单线程或多纤程协作调度）内共享全局状态**：
   - **不要用 `shared(mutex) T`**（白白付出原子操作与锁开销）！
   - 若每个纤程需要独立副本（如请求 Trace ID、事务上下文）：用 **`FiberLocal<T>`**；
   - 若整个堆域共享一份单例（如域级配置或对象池）：用 **`@tls static`**（域局部静态绑定，只读非拥有语义，内部可变经 `gc T` 等表达）。
2. **真正跨越多个 OS 线程（如 `WorkPool.spawn_parallel` 或多 `SyncContext`）**：
   - **只读配置表 / 词典 / 静态路由表**：用 **`shared T`**（规范形省略 `readonly`，写 `shared(readonly) T` 会触发非规范形警告 `W0302`；初始化后冻结只读，多线程零锁并发读取，仅原子引用计数）；
   - **跨线程计数器 / 状态标志**：用 **`shared(atomic) i64`** / **`shared(atomic) bool`**；
   - **跨线程无锁指针交换（Treiber Stack / 无锁队列节点）**：用 **`AtomicHeap<T>`** 或 **`AtomicShared<T>`**（[`P-08`](../specs/proposal/lock_free_atomic_pointers_proposal.md)）；
   - **跨线程可变业务容器**：用 **`shared(mutex) T`** 或 **`shared(rwlock) T`**。

---

### 场景 8：高频临时数组与 C FFI 互操作 $\longrightarrow$ `[N]T`、`new stack [n]T` 与 `@repr(C)`

1. **函数内临时缓冲区**：
   - 编译期长度固定（如 SHA-256 的 64 字节块、定长协议头）：直接用栈数组 **`var block = [64]u8 { fill: 0 }`**（注意：编译期常量长度若误用 `new stack [64]u8 { fill: 0 }` 会报警告 `W0303`）；
   - 运行期长度才能确定，但只在当前函数帧内临时使用（如动态桶统计、短报文拼装）：用 **`var buf = new stack [n]u8 { fill: 0 }`**（[`next/07`](../specs/reference/10_stack_dynamic_alloc.md)，`n: isize`、`T` 为平凡非视图类型），产出 `[]u8` 切片视图且在 `var` 绑定下支持原位 `buf[i] = v` 写入，在旁路帧栈上 $O(1)$ 分配、函数返回自动回拨，完全省去 `Vec<u8>` 堆分配开销！
2. **C FFI 互操作（`v0.3`，[`P-02 v2`](../specs/proposal/c_ffi_and_domain_boundary_completion_proposal.md)）**：
   - 传给 C 函数的数据结构一律加 **`@repr(C)`**（仅限 `FfiSafe` 平凡值）；
   - `@repr(C)` 结构体本身是普通 `TrivialCopy` 值，在 Jenny 侧可以**自由放入栈、`heap T`、`Vec<T>`、`BumpArena`、`handle(own) T`、`gc T`、`shared(mode) T` 等任何内存域**；
   - 当把 `Vec<CVertex>` 或 `@repr(C) struct` 的指针临时借给 C 函数读取/写入时，使用 `uncheck(ffi)` 冻结借用窗口，无需拷贝内存。

---

### 场景 9：后台线程构建复杂图/资产 $\rightarrow$ 零拷贝跨线程传输 $\longrightarrow$ 首选 `扁平 Vec<Node> + 整数索引图 (IndexGraph)`（阶段 3 提案 `P-21 丙` 扩展 `BumpArena` 整包移交）

**适用特征**：
- 工作线程加载并解析了含内部交叉引用或回边的复杂图结构，需要**零拷贝将整个图移交给主线程**，或打包进 `shared Graph` 供所有线程同时无锁读取。

**两种正交范式**：

1. **范式 A（现行规范首选，多线程同时零锁只读共享 `Send + Sync`）：扁平 `Vec<Node>` + `u32`/`isize` 索引图 (`IndexGraph`)**
   - 现行规范中 `BumpArena`、`handle`、`gc` 均为 `DomainBound`（`!Send`）；且若需要将图放进 **`shared Graph` 让所有 OS 线程同时无锁并发读取**：
   - 用 `Vec<Node>` 集中连续存储节点，节点间的边用 `u32` 或 `isize` 下标表示（`-1` 或 `u32.MAX` 表示空）；
   - 整个 `IndexGraph` 同时满足 **`Send + Sync`**，在 `v0.4` 可直接通过 `new shared own graph` 全线程零锁共享！
2. **范式 B（阶段 3 提案 [`P-21 丙`](../archive/v0.2-landed-proposals/arena_cross_thread_transfer_and_global_table_proposal.md) 拟支持：单线程独占移交 `Send`）：`BumpArena` + 无品牌 `arena Node` 对象树宿主**
   - 当目标是“后台线程在 `BumpArena` 中构建节点树（持无品牌 `arena Node`），完成后**通过 `own` 整包移交给主线程或下一阶段线程独占使用**”时：
   - 提案 `P-21` 通过进程级全局 `ArenaTable` 与 `owner_domain` 归属迁移，支持将静态字段路径上的 `BumpArena` 与无品牌 `arena Node` 引用一起通过 `own` 跨线程发送（发送端校验零活跃借用，接收端切换 `owner_domain`），无需修改节点内的胖指针。

```jenny
pub struct GraphNode {
    pub weight: f32
    pub first_edge: isize   // 邻接边表下标（-1 表示无出边）
}

pub struct GraphEdge {
    pub target_node: isize  // 目标节点下标
    pub next_edge: isize    // 同源下一条边下标（链式前向星）
}

pub struct IndexGraph {
    pub nodes: Vec<GraphNode>
    pub edges: Vec<GraphEdge>
} // IndexGraph 同时满足 Send + Sync，可放入 shared IndexGraph 供多线程并发只读！
```

---

### 场景 10：自包含零拷贝解析文档（结构体同时持有源缓冲区与子串切片） $\longrightarrow$ `BumpArena + arena str` 同包封装或 `Span` 偏移对

**适用特征**：
- 读取一整块源码文本或网络报文后，解析出结构化记录，希望记录中的字符串字段直接指向源缓冲区（零二次内存拷贝），且能将该结构体作为函数返回值整体返回。

**为什么不能直接写 `struct Doc { raw: String, tokens: Vec<str> }`？**
- `str` 是借用视图（`IsView = true`）：首先 `Vec<T: NonView>` 静态禁止装入视图元素（`E0515`）；其次含视图字段的 `struct` 整体染为视图，禁止携局部源作为函数返回值逃逸（`E0207` / `E0203`）。

**两种标准解法**：
1. **单并发域内零拷贝切分与返回：使用 `BumpArena` + `arena str` 同结构体封装（[`next/04 §6.5`](../specs/reference/11_arena_domain.md) + `P-35`）**：
   - 将源串通过 `a.alloc_str(raw)` 拷入 Arena 一次，后续所有子串切分 `full[i..j]` 均产出同域 `arena str`（$O(1)$ 零拷贝，且 `ArenaStorable`、`¬IsView`！）；将 `pool: BumpArena`（`own a` 移入）与 `arena str` 字段装入同一 `Document` 结构体并标注 `@safe` 说明同寿关系即可从函数返回（若调用方提前移出并销毁 `pool`，后续对 `arena str` 的访问也会由代际号安全拦截而绝无 UAF）：
   ```jenny
   pub struct Document {
       pub pool: BumpArena
       pub first_tok: arena str
   }

   @safe("pool moves into Document together with first_tok, preserving arena lifetime")
   pub fn parse_doc(raw: str) -> Document {
       val a: BumpArena = BumpArena.new(4096)
       val full: arena str = a.alloc_str(raw)
       val sub: arena str = full[0..4]
       return Document { pool: own a, first_tok: sub }
   }
   ```
2. **需跨线程传输或放入 `shared` 多线程同时共享（`Send + Sync`）时：使用 `String` + `Span { start: isize, len: isize }`**：
   - 保存源 `String` 与整数偏移量对，读取时按 `raw.slice(span.start, span.len)?` 投影为局部 `str` 视图。

---

## 5. 跨域嵌套与承载红线速查表（什么能放进什么？）

为了防止跨存储域组合引发悬垂视图、跨存储泄漏环或析构丢失，编译器通过内建自动标记特征（`NonView`、`Boxable`、`ArenaStorable`，`P-33`）与类型谓词封闭表（[`next/01 §4.3`](../specs/reference/03_traits_and_generics.md)）执行静态门禁。编写复合类型时请遵守以下承载矩阵（注意：引用构造器禁止直接嵌套另一引用构造器或 `T?` `E0304`，跨域组合须经具名 `struct` 字段或 `Vec` 容器元素表达）：

| 外层宿主（容器/对象） \ 内层字段类型 | 标量 / 平凡 `struct` | `heap T` / `Vec<T>` / `String` | `handle(own) T` *(主柄)* | `handle T` *(弱柄)* / `gc(weak) T` | `arena T` / `arena str` / `arena []T` | `gc T` *(强引用)* | `borrow T` *(借用守卫)* | `str` / `[]T` *(借用视图)* |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **栈局部变量 / 函数帧** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **`heap T` / `Vec<T>`** | ✅ | ✅ | ✅ | ✅ | ✅ *(逃逸出局部域须 `@safe`，静态必死报 `E0322`)* | ✅ | ✅ *(此时宿主染为 `TreeOnly`，逃逸告警 `W0201`)* | ❌ (`E0203` / `E0515`) |
| **`BumpArena` 对象 (`new arena(a) T`)** | ✅ | ❌ (`E0327` `NeedsDrop`) | ❌ (`E0327` `NeedsDrop`) | ✅ | ✅ | ❌ (`E0327` 含 `gc`) | ❌ (`E0327` `TreeOnly`) | ❌ (`E0327` 用 `arena str` / `arena []T`) |
| **句柄载荷 (`new handle T`)** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ❌ (`E0335` `TreeOnly`) | ❌ (`E0203`) |
| **托管堆对象 (`new gc T`)** | ✅ | ✅ *(禁自定义 `drop` `E0213`)* | ✅ | ✅ | ✅ | ✅ | ❌ (`E0335` `TreeOnly`) | ❌ (`E0203`) |
| **跨线程共享 (`new shared(mode) T`，v0.4)** | ✅ | ✅ *(要求 `T: Send`)* | ❌ (`E0704` `!Send`) | ❌ (`E0704` `!Send`) | ❌ (`E0704` 现行 `!Send`；`P-21` 仅开放独占 `own` 移交) | ❌ (`E0704` `!Send`) | ❌ (`E0704` `!Send`) | ❌ (`E0203` / `E0704`) |
| **C 兼容结构体 (`@repr(C) struct`，v0.3)** | ✅ | ❌ (`E0601` 非 `FfiSafe`) | ❌ (`E0601`) | ❌ (`E0601`) | ❌ (`E0601`) | ❌ (`E0601`) | ❌ (`E0601`) | ❌ (`E0601` 用 `raw T`) |

### 三条最好记的架构口诀

1. **“视图与守卫不上图”**：借用视图（`str` / `[]T`）和运行期借用守卫（`borrow T`）是**临时访问凭证**，只留在栈帧或局部独占树中；需要长期存入图节点、句柄载荷或托管堆时，存**拥有者或弱句柄本身**（存 `String`、`arena str`、`handle T`），用时再取视图或 guard。
2. **“Arena 只装免析构数据”**：凡是离开作用域需要跑析构释放外部堆内存的类型（`String`、`Vec`、`heap T`、`handle(own) T`）都不能塞进 `BumpArena`；在 Arena 内表示字符串用 `a.alloc_str(s) -> arena str`，表示动态数组用 `a.alloc_slice(xs) -> arena []T`，表示外部资源引用用弱句柄 `handle T`。
3. **“能指主人用 Handle，同生共死用 Arena，树形独占用 Heap，无主共享才用 GC”**：按这句口诀选型，95% 以上的系统代码都能兼顾极致性能与零心智负担的内存安全。
