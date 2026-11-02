# Jenny 语言 `handle(own) T` 唯一所有权主柄、`handle T` 默认弱柄分离与存储域规则盲区修复提案（P-20）

> **提案编号**：P-20
> **状态**：待评审（`v2`，2026-11-02 红队对抗性推演修订：补入容器多元素并发借用不冻结、C15 规范化 `Eq` 判等、以及联动 `P-07` 以 `arena []T` 取代冻结 `Vec` 三项规则盲区修复）
> **作者**：Jenny 语言联合设计组
> **关联规范卷**：
> - [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../next/05_handle_and_runtime_borrow.md)（Handle 与运行期借用主卷）
> - [`docs/design/specs/next/04_arena.md`](../next/04_arena.md)（§4.2、§6.2、§6.5、§8.2：`arena []T` 取代冻结 `Vec` 恢复节点 `TrivialCopy` 可写性）
> - [`docs/design/specs/next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md)（§1.7 引用类型构造器与附录 A `HandleType` 文法）
> - [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md)（§1.2 `Eq` 规则与 §4.3 六大类型谓词封闭表 K-2）
> - [`docs/design/specs/next/08_diagnostics_registry.md`](../next/08_diagnostics_registry.md)（诊断码表：`E0221`、`E0301`、`W0301`）
> - [`docs/design/specs/next/10_builtins_registry.md`](../next/10_builtins_registry.md)（第四单一真值源：`handle(own) T`、`handle T`、`arena []T` 与内建方法登记）
> - [`docs/design/specs/core/02_ownership_and_borrowing.md`](../core/02_ownership_and_borrowing.md)（§2.2 唯一移动语义与 §3.4 `drop` 规则）
> - [`docs/design/specs/core/05_storage_classes.md`](../core/05_storage_classes.md)（§6 Arena 卡片与 §8 句柄卡片）
> **建议合入阶段**：**阶段 2 切片 `S2.2`（Handle 统一句柄表）与 `S2.3`（Arena）开工前**（详见 §8 阶段评估与落地路线）

---

## 1. 背景与问题陈述（Motivation）

在现行候选规范 [`next/05_handle_and_runtime_borrow.md`](../next/05_handle_and_runtime_borrow.md) 中，`handle T` 被设计为无主的 `TrivialCopy` 类型（`8B { idx: u32, gen: u32 }`），所有句柄副本平权，对象销毁必须通过手动调用 `h.invalidate() -> void ! HandleError` 完成。

重新审视该设计，现行“无主 `handle T` + 手动 `invalidate()`”模型存在四个结构性痛点：

1. **违背 RAII 自动清理原则，漏调 `invalidate()` 即内存泄漏**：
   - 在 Jenny 中，`heap T`、`Vec<T>`、`String`、`borrow T` 等一切资源型对象均在离开词法作用域（或从容器中移除、宿主析构）时按 LIFO 自动销毁；
   - 唯独 `handle T` 因是 `TrivialCopy`，离开作用域时无任何动作；一旦业务分支、提前 `return` 或 `?` 错误传播路径漏写 `h.invalidate()`，句柄槽位与目标对象就会一直泄漏到整个并发域退出（`next/05 §2.2.1`）。
2. **所有权与观察权混为一谈，任何观察者副本均可越权销毁对象**：
   - 引入句柄的核心场景（ECS 实体表、会话/连接池、UI 节点树、双向图回边、事件回调）本质上是 **“1 处持有对象生命周期所有权（主表或创建者），N 处持有轻量级世代引用（`{ idx, gen }` 观察者）”**；
   - 现行设计未区分“拥有者”与“观察者”，任何拿到 `handle T` 副本的只读观察方都可以调用 `h.invalidate()` 将对象提前销毁，破坏了模块化权限边界。
3. **与语言级 `drop` 机制割裂**：
   - 现行 `next/05 §2.2.1` 规定对 `handle T` 写 `drop h` 报 `E0221`，强制用户改写 `h.invalidate()`；当 `handle T` 存放在 `Vec<handle T>` 或 `HashMap<K, handle T>` 中时，`Vec.clear()` 或 `HashMap.remove()` 只能丢弃 `8B` 索引而**不会自动回收句柄表中的对象**，用户必须手写循环逐个 `invalidate()`。
4. **为什么让 `handle T` 默认代表弱语义、用 `handle(own) T` 表达唯一主柄最优？**
   - 在使用句柄的代码中，**约 10% 的位置是生命周期所有者**（`new handle` 创建点、主实体表 `Vec<handle(own) Entity>`），**约 90% 的位置是跨组件传递、副索引、图回边与回调持有的弱引用**；
   - 让日常高频书写的 **`handle T` 默认就是可拷贝的弱引用（`TrivialCopy`）**，而将唯一所有权主柄显式写为 **`handle(own) T`（`UniqueMove ∧ NeedsDrop`）**，既保证了 Token 经济性（90% 引用点零额外修饰），又与 `borrow(mut) T`、`gc(weak) T`、`arena(mut) T` 的 `关键字(修饰词) T` 语法家族 100% 同构，且不引入任何新保留字（`own` 已是现有关键字）。

---

## 2. 核心设计：主柄 `handle(own) T` 与弱柄 `handle T` 分离

### 2.1 类型双轨定义与对照矩阵

| 维度 | `handle(own) T`（唯一所有权主柄） | `handle T`（默认弱语义观察柄） |
| :--- | :--- | :--- |
| **角色定位** | 句柄表项与目标对象 `T` 的**唯一生命周期所有者** | 指向句柄表项的**可拷贝世代弱引用（观察者）** |
| **物理表示** | `8B { idx: u32, gen: u32 }`（32/64 位同布局） | `8B { idx: u32, gen: u32 }`（32/64 位同布局） |
| **所有权与移动谓词** | **`UniqueMove ∧ NeedsDrop`**（`¬TrivialCopy`，不可隐式复制，转移须写 `own`） | **`TrivialCopy ∧ ¬NeedsDrop`**（按位自由复制，无析构动作） |
| **产生方式** | 由 **`new handle T { ... }`**（或 `new handle own v`）直接返回 `handle(own) T` | 由主柄调用 **`owner.weak() -> handle T`** 派生（或只读传参退化，见 §2.3） |
| **可空性与空位优化** | 主柄本身**非空**（与 `heap T` / `gc T` 一致）；可空形式写 **`handle(own)? T`**，复用 `idx = u32::MAX` 空位优化（`8B` 零膨胀），支持 `.take()` | **内建空值 `null`**（`idx = u32::MAX`，沿用 C15）；禁止冗余写 `handle? T`（报 `E0301`） |
| **生命周期与自动清理** | **离开作用域、被覆写、从容器移除或执行 `drop h` 时，自动执行槽位失效（`gen++`）、完整析构 `T` 并释放对象内存** | 离开作用域无动作；当所属主柄 `handle(own) T` 析构后，所有存量 `handle T` 副本在下次 `.get()` / `.get_mut()` 时自动检出 `gen` 失配，规范化为 `null` 并返回 `HandleError.Invalid`（C15） |
| **读写借用 API** | `h.get() -> borrow T ! HandleError`<br>`h.get_mut() -> borrow(mut) T ! HandleError` | `w.get() -> borrow T ! HandleError`<br>`w.get_mut() -> borrow(mut) T ! HandleError` |
| **销毁权限** | 拥有销毁权（自动 RAII 析构或显式 `drop h`） | **无销毁权**（无 `invalidate()` 方法；对 `w: handle T` 写 `drop w` 报 `E0221`） |

### 2.2 文法产生式（`next/00` 附录 A）

在 [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.7 与附录 A 中，将 `HandleType` 扩展为与 `GcType`、`BorrowType` 同构的可选括号修饰形态：

```ebnf
HandleType     ::= "handle" [ "(" "own" ")" ] Type ;
```

- **零新保留字**：`handle` 与 `own` 均为现行 49 个全局保留字中的既有成员；
- **构造表达式语法不变**：创建表达式仍写为 `new handle T { ... }` 或 `new handle own expr`，其静态返回类型由 `handle T` 更新为 **`handle(own) T`**；
- **禁止 `new handle(own) T` 冗余写法**：`new` 构造头统一写存储类名 `new handle`（如同 `new gc`、`new arena(a)`），写 `new handle(own)` 在语法或语义层报 `E0308_NEW_UNKNOWN_OPTION`（提示直接写 `new handle`）。

### 2.3 主柄派生弱柄与只读传参退化（Ergonomics）

1. **显式派生 `.weak()`**：
   - `handle(own) T` 提供内建实例方法 `h.weak(self) -> handle T`（与 `gc T` 的 `g.weak(self) -> gc(weak) T` 完全对称）；
   - 该操作仅复制 `8B { idx, gen }` 寄存器值，不访问句柄表、无运行期失败分支、开销为 $O(1)$。
2. **只读位置隐式退化（`handle(own) T <: handle T`）**：
   - 当函数形参、变量初始化或容器元素期望弱柄类型 `handle T`，而实参为只读借入的主柄 `owner: handle(own) T` 时，允许 `handle(own) T` 直接退化为 `handle T`（等价于隐式调用 `owner.weak()`，按位拷贝 `8B { idx, gen }`，不移动 `owner` 的所有权！）；
   - **安全性证明**：退化仅拷贝观察索引 `{ idx, gen }`，原主柄 `owner: handle(own) T` 的所有权状态 `σ(owner)` 保持 `Alive`（若在函数实参位置则仅在调用期内只读借入），不会发生所有权双份拷贝或漏析构。

```jenny
struct Node {
    id: i64
    parent: handle Node              // 默认弱句柄（内建 null，TrivialCopy）
    children: Vec<handle(own) Node>  // 树形父子所有权：父节点析构时自动级联销毁全部子节点！
}

fn inspect_node(w: handle Node) -> i64 ! HandleError {
    val g: borrow Node = w.get()?
    return g.id
}

fn example() -> void ! HandleError {
    val root: handle(own) Node = new handle Node {
        id: 1,
        parent: null,
        children: Vec.new()
    }
    val w: handle Node = root.weak() // 显式派生 8B 弱句柄
    val id1: i64 = inspect_node(w)?
    val id2: i64 = inspect_node(root)? // 只读传参直接退化为 handle Node，无需手写 .weak()
} // <- root 出作用域：自动触发析构，槽位 gen++，释放 Node 及 children！
```

---

## 3. 生命周期、借用锁交互与 `drop` 边界规则（L0 安全公理推演）

将对象销毁从“显式返回 `HandleError` 的 `h.invalidate()`”改为“主柄 `handle(own) T` 的确定性析构（RAII / `drop`）”后，必须严格推演**主柄访问、弱柄访问与存活 `borrow` Guard 之间的交互不变式**。

### 3.1 主柄 `handle(own) T` 的借用溯源与同作用域静态防冲突（A15 层间相干性）

在旧方案中，`handle T` 是无主的 `TrivialCopy`，因此 `next/05 §6` 认为“Handle 通道的对象无词法根，条件 5（静态知识存在处不许 fallback）永不触发”。

引入唯一主柄 `handle(own) T` 后，**主柄本身就是词法可追踪的唯一所有权绑定**：

### 3.1 主柄 `handle(own) T` 的借用规则与容器多元素并发借用不冻结（修复红队刺探 1）

在引入唯一主柄 `handle(own) T` 后，如何协调**“直接局部主柄防误删”**与**“主表容器 `Vec<handle(own) T>` 多实体并发借用”**？

1. **`handle(own) T.get()` / `get_mut()` 的 `retView` 保持为 `—`（不向容器传染视图冻结）**：
   - `borrow T` / `borrow(mut) T` 是运行期计数守卫（`IsView(borrow T) = false`，`TreeOnly(borrow T) = true`），而非静态视图；
   - 若将 `handle(own) T.get()` 标记为 `retView = selfPlace`，当主柄存放在主表 `entities: Vec<handle(own) Entity>` 或 `HashMap<u64, handle(own) Entity>` 中时，执行 `val g1 = entities[i].get_mut()?` 会将整张 `entities` 表静态置为 `FrozenByView`，导致后续 `val g2 = entities[j].get_mut()?` 在编译期误报 `E0202`（无法从主表中同时借用两个不同实体），且无法从以 `owner: handle(own) T` 为形参的函数中带 `@safe` 返回 `borrow T`！
   - 因此，**`handle(own) T.get()` 与 `get_mut()` 在 `next/10` 中保持 `retView = —`**，从而保证 `entities[i].get_mut()?` 与 `entities[j].get_mut()?` 仅在运行期对各自槽位加锁（当 `i != j` 时 100% 并发成功，当 `i == j` 时确定性返回 `HandleError.Borrowed`）。
2. **同名局部主柄直接词法冲突拦截（`E0202`）与运行期兜底**：
   - 当对直接具名局部绑定 `owner: handle(own) T` 调用 `val g = owner.get()?` / `owner.get_mut()?` 时，若在 `g` 的同函数词法存活区间内直接对同名绑定写 `drop owner`、`own owner` 或 `owner = ...` 覆写，检查器按 A-12 词法可判冲突直接报 **`E0202_MUTATE_WHILE_BORROWED`**；
   - 经容器元素（如 `entities.remove(i)`）或跨函数/弱柄别名触发的“guard 存活期析构主柄”，由 §3.2 的句柄表项运行期借用计数 `table[idx].borrow != 0` 100% 确定性拦截（触发 `RUNTIME_BORROW_VIOLATION`）。
   - **正常作用域出口（LIFO 零冲突）**：`g` 声明于 `owner` 之后，按 `core/04 §4` LIFO 级联析构次序，作用域退出时 `g` 必定先析构（解锁槽位 `borrow` 计数），随后 `owner` 再析构（此时 `borrow == 0`），100% 无冲突。
3. **主柄存活性静态保证**：
   - 只要主柄 `owner: handle(own) T` 存活，没有任何其他地方能销毁该句柄槽位；
   - 因此对 `owner: handle(own) T` 调用 `owner.get()` / `owner.get_mut()` 时，**不可能发生 `HandleError.Invalid`**，唯一可能的运行期错误是某处正持有冲突的借用锁（返回 `HandleError.Borrowed`）。

### 3.2 主柄析构遇外部弱柄存活 Guard 的运行期协议（与 `rcheck` 通道完全统一）

若某处通过弱柄 `w: handle T` 获取了 `val g: borrow T = w.get()?`，且在 `g` 尚未析构解锁时，主柄 `owner: handle(own) T` 提前析构（例如在 `g` 存活期间显式执行 `drop owner`，或 `owner` 位于内层块而 `w` 与 `g` 位于外层块，或 `g` 经 `@safe` 逃逸）：

由于析构函数（`drop`）不可返回业务错误，其运行期行为与 [`next/05 §3.1`](../next/05_handle_and_runtime_borrow.md) 第 3 条（`rcheck` 普通对象通道中根对象在 guard 存活期被析构）**完全统一**：

1. **析构检查**：`handle(own) T` 析构时检查句柄表项 `table[idx]`：
   - **正常路径（`table[idx].borrow == 0`）**：
     1. `table[idx].gen++`（若达到 `u32::MAX` 饱和上限则标记表项永久退役，不入 freelist，`M-V4-02`）；
     2. 执行目标对象 `T` 的完整合成析构（含用户 `drop` 钩子与字段级联析构）；
     3. 释放对象内存，清空表项并归还至域 freelist。
   - **违例路径（`table[idx].borrow != 0`，即仍有未归还的 `borrow` guard）**：
     1. 立即将 `table[idx].gen++`（阻止任何后续新 `.get()` 借用），但**不释放对象内存、不执行 `T` 析构**（保证外围存活的 guard 在故障展开析构解锁前绝不发生物理 UAF，守恒 $\Omega_1$）；
     2. 触发可恢复级故障 **`RUNTIME_BORROW_VIOLATION`（`F0404`）**，诊断事件精确记录主柄析构位置、句柄逻辑值 `{ idx, gen }`、当前活跃 guard 的加锁源码位置及关联的 `@safe` 申明；
     3. 在开发配置下进程确定性终止并输出诊断；在生产配置下拆除当前隔离单元（`next/02 §11`），并在域结束协议（`next/05 §2.2.1`）中回收残留表项。

### 3.3 显式查询与受控非故障关闭 API：`is_borrowed()` 与 `try_drop()`

为了支持池管理器或会话表在不确定外部是否有活跃弱柄借用时进行“探测式安全清理”而不触发 `RUNTIME_BORROW_VIOLATION` 故障，提供两个轻量内建方法：

1. **`h.is_borrowed(self) -> bool`**（主柄 `handle(own) T` 与弱柄 `handle T` 均提供）：
   - 对 `handle(own) T`：返回当前槽位 `table[idx].borrow != 0`；
   - 对 `handle T`：若句柄有效且当前 `table[idx].borrow != 0` 返回 `true`，若句柄为空或已失效（触发 C15 规范化）返回 `false`；
   - 由于 `handle(own) T` 与句柄表均为域私有（`!Send`，单线程串行执行，无抢占），`if !owner.is_borrowed() { drop owner }` 之间不存在任何并发交错，检查通过后 `drop owner` 100% 保证零故障成功！
2. **`opt_h.try_drop(mut self) -> void ! HandleError`**（挂载于可空主柄 `handle(own)? T`）：
   - 若 `opt_h` 为 `null`：返回 `HandleError.Invalid`；
   - 若 `opt_h` 非空但 `table[idx].borrow != 0`：**保持 `opt_h` 原值不变（不丢失所有权）**，返回 `HandleError.Borrowed`；
   - 若 `opt_h` 非空且 `table[idx].borrow == 0`：将 `opt_h` 置为 `null`，推进 `gen++`，完整析构并释放对象，返回 `void`。

> **移除 `invalidate()`**：原 `h.invalidate() -> void ! HandleError` 方法正式退役，由 `handle(own) T` 的自动 RAII 析构 / `drop owner` 及 `handle(own)? T.try_drop()` 全面取代。

---

## 4. 类型谓词封闭表（组件 `K-2`）与存储域交互

在 [`next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) §4.3 的六大类型谓词封闭表与 `Send`/`Sync` 表中，将原单一 `handle T` 行拆分为 `handle(own) T` 与 `handle T` 两行：

| 类型构造器 | 所有权分类 | `NeedsDrop` | `IsView` | `TreeOnly` | `DomainBound` | `ArenaStorable` | `MayContainStrongGc` | `Send` | `Sync` |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **`handle(own) T`** | **`UniqueMove`** | **`true`** | `false` | `false` | `true` | **`false`** *(因 `NeedsDrop`)* | `false` *(句柄表自身为第 5 类复合根)* | `false` | `false` |
| **`handle T`** *(弱柄)* | **`TrivialCopy`** | **`false`** | `false` | `false` | `true` | **`true`** | `false` | `false` | `false` |

### 关键交互说明：

1. **为什么 `ArenaStorable(handle(own) T) = false` 而 `ArenaStorable(handle T) = true`？**
   - `BumpArena` 不逐个执行域内对象的析构函数（`next/04 §6.2`：`ArenaStorable(U) ⟹ ¬NeedsDrop(U)`）。若将唯一主柄 `handle(own) T` 放入 Arena，Arena 整块释放时不会调用主柄的析构，导致句柄表中的对象泄漏；
   - 而弱柄 `handle T` 为 `TrivialCopy ∧ ¬NeedsDrop`，可自由存入 Arena 节点（`ArenaStorable` 基例不变），主柄留在外部容器或栈帧管理寿命。
2. **为什么 `TreeOnly(handle(own) T) = false` 且 `MayContainStrongGc(handle(own) T) = false`？**
   - **支持主柄嵌套与树形/图结构持有**：允许 `handle` 载荷（如父节点 `Node`）或 `gc` 对象持有 `handle(own) Child`。当外层 `Parent` 析构时，其合成析构自动级联触发 `handle(own) Child` 的析构；
   - **GC 追踪覆盖不变**：`next/03 §3.2` 第 5 类复合根已规定“整张句柄表作为域级复合根”，后备追踪器直接扫描句柄表中所有存活表项（按表项 `type_id` 调用 `trace_fn`），无需通过 `handle(own) T` 索引二次追踪；
   - **域结束兜底不变（`next/05 §2.2.1`）**：即便用户通过可变载荷字段构造了 `handle(own)` 循环持有（如槽 0 的对象持有槽 1 的 `handle(own)`，槽 1 持有槽 0 的 `handle(own)`），域结束第 2.1 步仍按表项序号升序遍历工作集；当析构钩子内部级联触发某 `handle(own) T` 的合成析构时：
     - 若目标表项仍在工作集中：按普通协议立即析构并移出工作集；
     - 若目标表项已在前序步骤被处理（`gen` 已递增或表已 `Drained`）：合成析构静默忽略，确保每个表项至多析构一次。
3. **基于 C15 规范化的 `Eq`（`==` / `!=`）支持与 `Ord` / `Hash` 排除规则（修复红队刺探 2）**：
   - **开放 `Eq`（`==` / `!=` / `.eq()`）**：为 `handle T` 与 `handle(own) T` 提供内建 `Eq` 实现。比较 `h1 == h2` 前，先对两侧执行 C15 规范化（若 `idx != u32::MAX` 且 `(table[idx].gen != gen || table[idx].type_id != T)`，将槽位写回 `idx = u32::MAX`），再比较规范化后的 `{ idx, gen }`——两个空句柄或已失效句柄恒相等（返回 `true`），两个有效句柄当且仅当指向同一表项且代际相同时相等；
   - **继续排除 `Ord` 与 `Hash`**：句柄不具备自然全序（禁 `Ord`）；由于有效句柄在主柄析构后会变为 `null`，若允许作为 `HashMap` 键会导致入表后哈希值改变破坏桶不变量，故继续排除 `Hash`（需用句柄作键时应使用业务 ID 如 `u64`）。

---

## 5. 内建登记表（`next/10`）与诊断码（`next/08`）变更清单

### 5.1 `next/10_builtins_registry.md` 登记项

#### 表 1 (`BUILTIN_TYPES`) 新增/更新行（阶段 2 `S2.2` / `S2.3`）：

| 名称 | 状态 | 实施阶段 / 依赖提案 | 展示蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `handle(own) T` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `8B { idx: u32, gen: u32 }` | 唯一所有权主句柄，经 `new handle T { ... }` 创建；析构时自动失效槽位并销毁 `T`；`handle(own)? T` 复用 `idx = u32::MAX` 空位优化；支持 `Eq` | `next/05 §1–§2` |
| `handle T` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `8B { idx: u32, gen: u32 }` | 默认弱语义句柄，经 `owner.weak()` 派生；内建 `null`（`idx = u32::MAX`）与 C15 观测规范化；支持 C15 规范化 `Eq`；禁止 `handle? T`（`E0301`）与 `drop`（`E0221`） | `next/05 §1–§2` |
| `borrow T`, `borrow(mut) T` | `vnext` | 阶段 2 (`S2.2`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `实现定义 (TreeOnly)` | 运行期读写借用守卫，析构时自动解锁表项或根对象借用计数 | `next/05 §4` |
| `arena []T`, `arena('a) []T` | `vnext` | 阶段 2 (`S2.3`, `P-07`/`P-20`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `24B { idx: u32, gen: u32, ptr, len } (32位 16B)` | Arena 只读切片（`ArenaStorable ∧ TrivialCopy ∧ ¬IsView`），经 `a.alloc_slice(s)` 创建，取代非平凡冻结 `Vec` | `next/04 §6.5, §8.2` |

#### 表 4 (`BUILTIN_METHODS`) 新增/更新行（阶段 2 `S2.2` / `S2.3`）：

| 宿主类型 | 方法/关联函数 | 状态 | 实施阶段 / 依赖提案 | 蓝图文件 | 类型参数 | 形参列表（含模态） | 返回类型与错误通道 | `retView` | 契约子句 | 规范出处 |
| :--- | :--- | :---: | :---: | :--- | :---: | :--- | :--- | :---: | :--- | :--- |
| `handle(own) T` | `weak` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `handle T` | `—` | `—` | `next/05 §1.1` |
| `handle(own) T` | `get` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `next/05 §2.3` |
| `handle(own) T` | `get_mut` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `next/05 §2.3` |
| `handle(own) T` | `is_borrowed` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `bool` | `—` | `—` | `next/05 §2.2` |
| `handle(own) T` | `eq` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self, other: handle(own) T)` | `bool` | `—` | `—` | `next/05 §1.2` |
| `handle(own)? T` | `try_drop` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(mut self)` | `void ! HandleError` | `—` | `—` | `next/05 §2.2` |
| `handle T` | `get` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `next/05 §2.3` |
| `handle T` | `get_mut` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `next/05 §2.3` |
| `handle T` | `is_borrowed` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `bool` | `—` | `—` | `next/05 §2.2` |
| `handle T` | `eq` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self, other: handle T)` | `bool` | `—` | `—` | `next/05 §1.2` |

### 5.2 `next/08_diagnostics_registry.md` 诊断码调整（零新增诊断码，复用现行码）

本提案**不需要新增任何 E-code 诊断码**，仅更新既有 4 个诊断码的适用描述：

1. **`E0221_DROP_NOTHING_TO_RELEASE`**：
   - 对弱句柄 `w: handle T`（`TrivialCopy`）写 `drop w` 报 `E0221`（修复建议提示：弱句柄无所有权，应销毁对应的主句柄 `drop owner`）；
   - 对主句柄 `owner: handle(own) T`（`UniqueMove ∧ NeedsDrop`）写 `drop owner` **合法**，立即执行槽位失效与对象析构。
2. **`E0301_REDUNDANT_HANDLE_NULLABLE`**：
   - 保持对弱句柄写 `handle? T` 报 `E0301`（因 `handle T` 已内建 `null`）；
   - 对主句柄写 **`handle(own)? T` 合法**（主柄非空，`handle(own)? T` 为可空主柄，使用 `idx = u32::MAX` 空位优化）。
3. **`E0307_NEW_NOT_CONSTRUCTIBLE`**：
   - `new handle T { ... }` 合法并返回 `handle(own) T`；若写 `new handle(own) T { ... }` 报 `E0308_NEW_UNKNOWN_OPTION`（提示直接写 `new handle T`）。
4. **`W0301_BOXED_OPTION_SUSPECT`**：
   - 覆盖 `handle T?` 与 `handle(own) T?`（提示若需可空主柄应写 `handle(own)? T`，若需弱柄直接写 `handle T`）。

---

## 6. 红队对抗性推演发现的三个规则盲区与修复细则

在结合全内存域最佳实践进行红队对抗性推演（Red-Team Adversarial Dry-Run）时，定位出 3 个跨越 `next/05`、`next/01` 与 `next/04` 的规则盲区，统一由本节固化修复规则：

### 6.1 盲区修复 1：主柄容器 `Vec<handle(own) T>` 多元素并发借用不冻结外层容器

- **问题复现**：
  主柄 `handle(own) Entity` 最典型的归宿是存放在管理器容器 `entities: Vec<handle(own) Entity>` 或 `HashMap<u64, handle(own) Entity>` 中。若 `handle(own) T.get()` 像静态视图方法（`Vec.as_slice`）那样标记 `retView = selfPlace`，则执行第一次借用 `val g1 = entities[i].get_mut()?` 时会将整张 `entities` 表静态置为 `FrozenByView`，导致紧接着借用另一个实体 `val g2 = entities[j].get_mut()?` 在编译期误报 `E0202`！
- **修复规则（写入 `next/05 §2.3` 与 `next/10`）**：
  1. `handle(own) T.get()` 与 `get_mut()` 的 `retView` 统一规定为 `—`（不产生 `Origin` 视图冻结边），允许从同一容器中同时借用任意多个不同实体的 `borrow` / `borrow(mut)` 守卫；
  2. 若 `i == j`（借用同一实体且含写借用），由句柄表项 `table[idx].borrow` 在运行期确定性返回 `HandleError.Borrowed`；
  3. 仅当对同一作用域内的直接局部主柄绑定 `owner: handle(own) T` 在其直接派生的 `g = owner.get()?` 词法存活期内显式写 `drop owner` / `own owner` 时，按 A-12 报编译期错误 `E0202`；其余经容器移除或别名触发的提前销毁由 §3.2 析构检查（`RUNTIME_BORROW_VIOLATION`）兜底。

### 6.2 盲区修复 2：开放基于 C15 规范化的 `handle T` / `handle(own) T` 相等比较（`Eq`）

- **问题复现**：
  在 ECS 实体交互（如 `fn attack(attacker: handle Entity, target: handle Entity)`）、双账户转账或双向链表操作（判断 `node == self.tail`）中，若 `attacker` 与 `target` 指向同一对象，连续调用两次 `.get_mut()?` 会触发 `HandleError.Borrowed`。调用方必须先写 `if attacker == target { return }` 进行自指短路判断。但此前 `P-03` 为防止位模式泄漏 C15 未规范化失效态，将 `handle T` 排除出了 `Eq`，导致无法判等。
- **修复规则（写入 `next/05 §1.2` 与 `next/01 §1.2`）**：
  1. **`handle T` 与 `handle(own) T` 实现内建 `Eq`（支持 `==`、`!=` 与 `.eq()`，并可参与外层 `struct`/`enum` 的自动 `Eq` 合成）**；
  2. **C15 规范化判等语义**：执行 `h1 == h2` 时，先对 `h1` 与 `h2` 分别执行 C15 活性校验与规范化（若 `idx != u32::MAX` 且句柄表项已失效，则将当前槽位规范化为 `idx = u32::MAX`），随后比较规范化后的 `{ idx, gen }`：
     - 两个空句柄或已失效句柄比较恒得 `true`（遵守 C15“空值与失效值对用户完全不可区分”）；
     - 两个有效句柄当且仅当 `h1.idx == h2.idx && h1.gen == h2.gen` 时得 `true`；
     - 允许主柄 `owner: handle(own) T` 与弱柄 `w: handle T` 之间通过只读退化直接判等（如 `if owner == w`）。
  3. **`Hash` 与 `Ord` 仍保持禁止**：因句柄失效后等价于 `null`，若允许 `Hash` 会破坏哈希表键的不变性，故 `handle T` 仍不实现 `Hash` 与 `Ord`。

### 6.3 盲区修复 3（联动 `P-07`）：在 `next/04` Arena 中以 `arena('a) []T` 全面取代“冻结 `Vec<T>`”，恢复含列表节点的 `arena(mut)` 可写性

- **问题复现**：
  在现行 [`next/04_arena.md`](../next/04_arena.md) §4.2 与 §8.2 中，若 Arena 节点 `struct AstNode<'a>` 需要持有子节点列表，旧方案让其持有“冻结 `Vec<arena('a) AstNode<'a>>`”。但 `next/04 §4.2` 同时规定：**只有满足 `TrivialCopy(T) ∧ ¬IsView(T)` 的平凡对象才允许通过 `arena(mut) T` 修改字段；含冻结 `Vec` 的对象属“非平凡对象”，强制终生只读（写 `arena(mut)` 报 `E0323`）**！这导致编译器 AST 或场景图节点一旦拥有子节点列表，后续 Pass 就无法原地回填 `node.inferred_type` 或 `child.parent` 字段。
- **修复规则（联动 [`P-07 §3.2`](./compile_time_spin_and_syntax_tail_proposal.md) 写入 `next/04 §4.2, §6.2, §6.5, §8.2`）**：
  1. **正式引入 `arena []T` / `arena('a) []T`（Arena 切片）取代冻结 `Vec<T>`**：
     - 物理表示为 `24B { idx: u32, gen: u32, ptr: ptr<T>, len: isize }`（32 位下 `16B`），与 `arena str` 完全同构；
     - 类型谓词为 **`TrivialCopy ∧ ArenaStorable ∧ ¬IsView ∧ DomainBound ∧ ¬Send`**（要求元素 `T` 满足 `ArenaStorable(T) ∧ TrivialCopy(T)`）；
     - 由 `a.alloc_slice(src: []T) -> arena('a) []T` 或 `a.alloc_slice_fill(n: isize, fill: T) -> arena('a) []T` 创建，支持 `s[i]` 下标读取、`s.len()` 与 `s[i..j]` 同域零拷贝子切片。
  2. **裁撤 `next/04 §8.2` 的“冻结 `Vec`”特例**：
     - `Vec<U>` 统一按 `NeedsDrop = true` 归入 `¬ArenaStorable`（报 `E0327`），消除编译器对 `Vec` 进入 Arena 时的特殊冻结搬迁分支；
     - 由于 `arena('a) str` 与 `arena('a) []T` 均满足 **`TrivialCopy ∧ ¬IsView`**，全部合法的 `ArenaStorable` 结构体天然都是 `TrivialCopy ∧ ¬IsView` 平凡对象！
     - **直接收益**：包含文本（`arena('a) str`）与子节点列表（`arena('a) []arena('a) AstNode<'a>`）的 AST / 图节点天然支持 `arena(mut, 'a) AstNode<'a>`，可在后续 Pass 中零分配原地回填 `parent`、`type_id` 等属性！

---

## 7. 典型工程范式对比（Before vs After）

### 场景：会话管理器（主表持有 `handle(own) Session`，外部组件持有 `handle Session`）

```jenny
struct Session {
    id: u64
    active: bool
}

struct SessionManager {
    // 主表直接持有唯一所有权主柄：移除元素或 SessionManager 析构时自动回收全部句柄槽位！
    sessions: Vec<handle(own) Session>
}

impl SessionManager {
    pub fn spawn(mut self, id: u64) -> handle Session {
        val owner: handle(own) Session = new handle Session { id: id, active: true }
        val weak_ref: handle Session = owner.weak()
        self.sessions.push(own owner)
        return weak_ref // 向外分发 8B TrivialCopy 弱句柄
    }

    pub fn close_all(mut self) -> void {
        // 直接清空 Vec，每个 handle(own) Session 元素自动析构（gen++ 并释放 Session）！
        // 再也不需要像旧设计那样手写 for 循环逐个调用 .invalidate()！
        self.sessions.clear()
    }
}
```

---

## 8. 提案进入规范的阶段评估（Stage & Gate Assessment）

### 8.1 当前主线进度盘点

对照 [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md)：
- **阶段 1（M3 + M4 + `next/01`）**：当前处于阶段 1 收尾切片 `S1.6`（独立复验通过后即准出阶段 1）；
- **阶段 2（M5 同步存储域：`S2.1` `new stack` $\rightarrow$ `S2.2` `next/05` Handle 与 `borrow`/`rcheck` $\rightarrow$ `S2.3` Arena $\rightarrow$ `S2.4`–`S2.7` GC）**：**尚未开工**；编译器与 `jrt` 中 `handle T` 的运行期表（`HandleTable`）与语义检查将在 **`S2.2`** 首次实现，Arena 将在 **`S2.3`** 首次实现。

### 8.2 为什么最佳合入时机是 **阶段 2 入口（`S2.1` 之后、`S2.2` / `S2.3` 开工前）**？

1. **零返工成本（在 `S2.2` / `S2.3` 实现前一次到位）**：
   - 目前编译器仅在 C1 解析器（`rd_parser.ts`）和 `S1.2` 谓词表（`predicates.ts`）中有 `handle T` 与 `arena T` 的静态桩，尚未实现 `S2.2` 的 `HandleTable`、`get()`/`get_mut()` 及 `S2.3` 的 `ArenaTable`；
   - 若在 **`S2.2` 开工前**将 `P-20 v2` 合入规范并同步更新 `grammar-sync`、`predicates.ts`、`next/05` 与 `next/04`，`S2.2` 与 `S2.3` 就能直接按新规则一次性实现编译器静态检查与 `jrt` 运行时，完全避免先实现旧版 `invalidate()` / 冻结 `Vec` 再推倒重改的返工。
2. **不干扰当前正在收尾的 `S1.6` 阶段 1 独立复验**：
   - 按 `AGENTS.md §3.3` 与实施规划纪律，`S1.6` 正在等待阶段 1 闭环复验；不在 `S1.6` 中途穿插修改规范，待 `S1.6` 复验通过、进入阶段 2 时，作为 `S2.2` 的前置规范修订一步到位。
3. **影响面收敛且边界清晰**：
   - 合入时仅触及：
     - `next/00`（`HandleType` 产生式加 `[ "(" "own" ")" ]`，跑 `grammar-sync`）；
     - `next/01 §1.2 & §4.3` & `compiler/src/verify/predicates.ts`（补 `handle(own) T` 谓词行，开放 `handle` 的 C15 规范化 `Eq`）；
     - `next/05` & `core/05 §8`（主柄 `handle(own) T` 自动析构 + 弱柄 `handle T` + 容器多元素借用不冻结 + C15 `Eq`）；
     - `next/04` & `core/05 §6`（联动 `P-07 §3.2`，以 `arena []T` / `arena('a) []T` 取代冻结 `Vec`，使全部 `ArenaStorable` 结构体保持 `TrivialCopy` 并支持 `arena(mut)`）；
     - `next/08` & `next/10`（更新 `E0221`/`E0301` 描述与 `handle(own) T`、`handle T`、`arena []T` 方法表）；
     - 35 号公理语料（`A10-P1`、`A11-N2`）与 `spec_corpus` 中涉及 `handle` / `arena` 的待跑（`gap`/`parse`）用例。

### 8.3 建议落地步骤（合入 Checklist）

| 步骤 | 时间节点 | 动作 |
| :---: | :--- | :--- |
| **Step 1** | **当前（提案评审）** | 用户审阅并拍板本提案（`P-20 v2`）的 `handle(own) T` + `handle T` 设计、析构冲突规则与三项红队盲区修复（§2–§6）。 |
| **Step 2** | **阶段 2 启动 / `S2.2` 开工前** | 同批修订 `next/00`、`next/01`、`next/04`、`next/05`、`next/08`、`next/10`、`core/05 §6 & §8` 及 35 号语料中的 `handle` 用例，运行 `grammar-sync`、`diag-sync`、`builtin-sync` 确保 E1–E4 真值源门禁全绿。 |
| **Step 3** | **阶段 2 切片 `S2.2` & `S2.3`** | 在 `S2.2` 按 `handle(own) T` + `handle T` 实现 `HandleTable`，在 `S2.3` 按 `arena('a) []T` 实现 `ArenaTable`，翻转 `spec_corpus` 与 35 号语料并完成运行级故障验证。 |
| **Step 4** | **阶段 2 末 `S2.8`** | 随阶段 2 独立复验通过，将 `next/05` 与 `next/04` 正式升格为“现行”。 |
