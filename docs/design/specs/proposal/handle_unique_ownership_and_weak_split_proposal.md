# Jenny 语言 `handle(own) T` 唯一所有权主柄、`handle T` 默认弱柄分离与存储域规则盲区修复提案（P-20）

> **提案编号**：P-20
> **状态**：待复审（`v2`，2026-11-02 按[阶段 2 提案统一评审](../../../tests/2026-11-02_stage2_proposals_review.md) §3.1、用户裁定与红队对抗性推演修订；v1 同日起草）
> **v2 用户裁定（2026-11-02）**：① 取消 `handle(own) T` 到 `handle T` 的隐式退化，一律写 `.weak()`；② 主柄析构时遇存活 guard 记**轻微级**诊断事件（`HANDLE_DESTROY_WITH_LIVE_GUARD`），对象析构延迟到 guard 全部归还（`Deferred`），不打断程序逻辑；③ 纳入红队推演三项盲区修复（容器多元素借用不冻结、弱柄 C15 规范化 `Eq` 判等、联动 `P-07` 以 `arena []T` 取代冻结 `Vec`）
> **合入前置**：L0 纸面推演已完成（[36 号](../tests/36_handle_own_weak_split_dry_run.md)，0 🔴）并通过独立复审（附录 A）；待 🟠-1（析构钩子效果计入推导集）裁定后同批合入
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
> - [`docs/design/specs/core/00_memory_model.md`](../core/00_memory_model.md)（A9、A10、A11、A15）
> - [`docs/design/specs/core/04_errors_and_effects.md`](../core/04_errors_and_effects.md)（§7 轻微级定义）
> - [`docs/design/specs/next/03_gc_and_managed_heap.md`](../next/03_gc_and_managed_heap.md)（§3.2 复合根、§12 域结束）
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
   - 使用句柄的代码里，生命周期所有者集中在少数位置（`new handle` 创建点、主实体表 `Vec<handle(own) Entity>`），多数位置是跨组件传递、副索引、图回边与回调持有的弱引用（比例待实测）；
   - 让高频书写的 **`handle T` 默认就是可拷贝的弱引用（`TrivialCopy`）**，唯一所有权主柄显式写为 **`handle(own) T`（`UniqueMove ∧ NeedsDrop`）**，与 `borrow(mut) T`、`gc(weak) T`、`arena(mut) T` 的 `关键字(修饰词) T` 语法家族同构，且不引入新保留字（`own` 已是现有关键字）。

---

## 2. 核心设计：主柄 `handle(own) T` 与弱柄 `handle T` 分离

### 2.1 类型双轨定义与对照矩阵

| 维度 | `handle(own) T`（唯一所有权主柄） | `handle T`（默认弱语义观察柄） |
| :--- | :--- | :--- |
| **角色定位** | 句柄表项与目标对象 `T` 的**唯一生命周期所有者** | 指向句柄表项的**可拷贝世代弱引用（观察者）** |
| **物理表示** | `8B { idx: u32, gen: u32 }`（32/64 位同布局） | `8B { idx: u32, gen: u32 }`（32/64 位同布局） |
| **所有权与移动谓词** | **`UniqueMove ∧ NeedsDrop`**（`¬TrivialCopy`，不可隐式复制，转移须写 `own`） | **`TrivialCopy ∧ ¬NeedsDrop`**（按位自由复制，无析构动作） |
| **产生方式** | 由 **`new handle T { ... }`**（或 `new handle own v`）直接返回 `handle(own) T` | 由主柄调用 **`owner.weak() -> handle T`** 显式派生（无隐式退化，见 §2.3） |
| **可空性与空位优化** | 主柄本身**非空**（与 `heap T` / `gc T` 一致）；可空形式写 **`handle(own)? T`**，复用 `idx = u32::MAX` 空位优化（`8B` 零膨胀），支持 `.take()` | **内建空值 `null`**（`idx = u32::MAX`，沿用 C15）；禁止冗余写 `handle? T`（报 `E0301`） |
| **生命周期与自动清理** | **离开作用域、被覆写、从容器移除或执行 `drop h` 时，自动执行槽位失效（`gen++`）；无存活 guard 时立即完整析构 `T` 并释放，否则延迟到 guard 全部归还（§3.2）** | 离开作用域无动作；当所属主柄 `handle(own) T` 析构后，所有存量 `handle T` 副本在下次 `.get()` / `.get_mut()` 时自动检出 `gen` 失配，规范化为 `null` 并返回 `HandleError.Invalid`（C15） |
| **读写借用 API** | `h.get() -> borrow T ! HandleError`<br>`h.get_mut() -> borrow(mut) T ! HandleError` | `w.get() -> borrow T ! HandleError`<br>`w.get_mut() -> borrow(mut) T ! HandleError` |
| **销毁权限** | 拥有销毁权（自动 RAII 析构或显式 `drop h`） | **无销毁权**（无 `invalidate()` 方法；对 `w: handle T` 写 `drop w` 报 `E0221`） |

### 2.2 文法产生式（`next/00` 附录 A）

在 [`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.7 与附录 A 中，将 `HandleType` 扩展为与 `GcType`、`BorrowType` 同构的可选括号修饰形态：

```ebnf
RefCtor         = ... | "handle" , [ "(" , "own" , ")" ] | ... ;   (* 既有 RefCtor 产生式；可空形式走 RefCtor , [ "?" ] , TypeExpr *)
```

- **零新保留字**：`own` 为现行全局保留字，`handle` 为现行上下文关键字（next/00 §1.2）；
- **构造表达式语法不变**：创建表达式仍写为 `new handle T { ... }` 或 `new handle own expr`，其静态返回类型由 `handle T` 更新为 **`handle(own) T`**；
- **禁止 `new handle(own) T` 冗余写法**：`new` 构造头统一写存储类名 `new handle`（如同 `new gc`、`new arena(a)`），写 `new handle(own)` 在语法或语义层报 `E0308_NEW_UNKNOWN_OPTION`（提示直接写 `new handle`）；
- **组合矩阵**：next/00 §1.7.1 须增补 `handle(own)` 行（如 `heap handle(own) T` 的 `E0304`）。

### 2.3 主柄派生弱柄：只有显式 `.weak()`

1. **显式派生 `.weak()`**：
   - `handle(own) T` 提供内建实例方法 `h.weak(self) -> handle T`（与 `gc T` 的 `g.weak(self) -> gc(weak) T` 对称）；
   - 该操作仅复制 `8B { idx, gen }`，不访问句柄表，没有运行期失败分支，也不移动 `h` 的所有权。
2. **没有隐式退化**（2026-11-02 用户裁定）：
   - `handle(own) T` 与 `handle T` 是两个类型，主柄值进入弱柄位置报 `E0345_TYPE_MISMATCH`（core/01 §1.4），修复建议提示写 `.weak()`；
   - 理由：v1 的隐式退化会让 `val h: handle S = new handle S { ... }`（临时主柄立即析构）、`return o`（局部主柄退出即析构）、`g(mut owner)`（经弱柄改写主柄）全部静默通过；也与 `heap T` 不隐式转 `T`（`E0216`）的立场一致；
   - 反向同样不成立：`handle T` 不能进入 `handle(own) T` 位置。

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
    val id2: i64 = inspect_node(root.weak())? // 没有隐式退化，主柄传给弱柄形参必须写 .weak()
} // <- root 出作用域：自动触发析构，槽位 gen++，释放 Node 及 children
```

---

## 3. 生命周期、借用锁交互与 `drop` 边界规则（L0 安全公理推演）

将对象销毁从“显式返回 `HandleError` 的 `h.invalidate()`”改为“主柄 `handle(own) T` 的确定性析构（RAII / `drop`）”后，必须严格推演**主柄访问、弱柄访问与存活 `borrow` Guard 之间的交互不变式**。

### 3.1 词法可判的冲突：编译错误（A15 层间相干性）

旧方案中 `handle T` 无词法根，`next/05 §6` 认为“Handle 通道的对象无词法根，条件 5（静态知识存在处不许 fallback）永不触发”。引入主柄后，主柄本身是词法可追踪的绑定，条件 5 对它生效：

1. **经主柄取 guard 并绑定时，绑定持有主柄位置的锁**：`val g: borrow T = owner.get()?` 的 `g` 按 core/02 §4.3 窄化锁同一机制（宿主锁令牌，与视图 `Origin` 分离）锁住 `owner`。`borrow T` 不是视图，不走 `Origin` 追踪，这里是新增规则，不是 `retView` 的推论；
2. **静态拦截**：`g` 存活的词法范围内对 `owner` 执行 `drop`、`own` 移交或覆写，报 **`E0202_VIEW_INVALIDATION`**；
3. **作用域出口无冲突**：`g` 声明在 `owner` 之后时，按 core/02 §3.2 的 LIFO 次序 `g` 先析构；声明在 `owner` 之前的 guard 槽（`var g: borrow T? = null` 后赋值）比主柄长寿，赋值报 `E0202`；
4. **不覆盖的路径**：经弱柄取的 guard、`@safe` 逃逸的 guard、经函数返回的 guard 没有词法根，走 §3.2 运行期协议。

**错误面**：主柄存活且域未封闭时，`owner.get()` / `get_mut()` 不会得到 `Invalid`，只可能得到 `Borrowed`。域结束第 4 步封闭后（next/03 §12），以及 `Destroying` 中已处理的表项，仍返回 `Invalid`，因此签名保留 `! HandleError`。

### 3.2 运行期冲突：延迟析构 + 轻微级诊断（2026-11-02 用户裁定）

主柄析构时借用计数非零，属于“析构点写错了，但程序仍可正常运行”。析构不能返回错误，也不需要打断程序：

1. **无存活 guard（`borrow == 0`）**：`gen++`（饱和则表项永久退役，`M-V4-02`）→ 完整合成析构 → 释放对象 → 表项归还 freelist；
2. **有存活 guard（`borrow != 0`）**：
   1. `gen++`：所有句柄此后得 `Invalid`，不会再产生新 guard；
   2. 记录**轻微级**诊断事件 **`HANDLE_DESTROY_WITH_LIVE_GUARD`**（沿用现行故障名，不新增 `FaultCode`）：主柄析构的源码位置、句柄逻辑值 `{ idx, gen }`、各存活 guard 的加锁位置及 `@safe` 申明。这就是定位错误析构点的依据；
   3. 表项进入 **`Deferred`** 状态：对象保留，表项不入 freelist；
   4. 已有 guard 继续有效，读写的是完好的对象；
3. **最后一个 guard 归还**（计数归零）：在该归还点同步执行合成析构、释放对象、归还表项。每个对象恰好析构一次；
4. **严格模式**：core/04 §7 的“可选严格模式”按可恢复级处理，供 CI 把这类错误拦下来；
5. **延迟析构中的故障**：钩子故障按普通析构处理，处于拆除过程时按 core/04 §7.6 升格；
6. **与 C7 的关系**：这条路径没有失败，不返回错误也不拆隔离单元，C7“handle 通道失败返回 `HandleError`”不受影响；`RUNTIME_BORROW_VIOLATION` 仍只用于普通对象通道。

**与域结束协议的衔接（next/05 §2.2.1）**：

- `Deferred` 表项计入 `Destroying` 工作集，按序处理：计数为 0 则析构；非零则跳过并记录事件，跳过即定局，沿用“不做延后析构”；
- 进入 `Destroying` 后 guard 归还只减计数，不触发析构，析构一律由工作集推进，保证顺序可复现。

**需要接受的代价**：

- 析构点后移：钩子里释放文件、连接等外部资源的时机晚于源码写的位置，内存也多占到 guard 归还。core/04 §7 轻微级定义“只损失资源（内存不能归还）”要相应补上“资源释放延后”；
- 钩子在 guard 归还点运行，可能位于另一个包的函数里。能力标签按**主柄析构点**计入推导集，归还点不重复计入（§8 第 3 条推演）；
- 生产配置下只记录（同类合并、限频），需要靠严格模式或诊断审计发现。
- 延迟析构在归还 guard 的纤程上运行，钩子不应依赖 `FiberLocal`（36 号 🟠-2）；
- 观测规范化（C15）只作用于弱柄，主柄不写回 `null`（36 号 🟡-3）。

### 3.3 查询 API：`is_borrowed()`

`h.is_borrowed(self) -> bool`（主柄与弱柄都提供）：

- 主柄：返回 `table[idx].borrow != 0`；
- 弱柄：句柄有效且 `borrow != 0` 返回 `true`；为空或已失效（触发 C15 规范化）返回 `false`。

需要在析构前主动避开延迟的代码写 `if !owner.is_borrowed() { drop owner }`。句柄表域私有、单线程串行，两步之间没有交错。

> **移除 `invalidate()`**：由主柄自动析构与 `drop owner` 取代。v1 的 `try_drop()` 随之删除：`drop` 不再有失败路径，不需要“可能失败的析构”。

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
3. **`Eq` / `Ord` / `Hash` 规则（更新 `P-03` / `S1.4c-3`，详见 §6.2）**：
   - `handle T` 实现基于 C15 观测规范化的内建 `Eq`（支持 `==`、`!=` 与 `.eq()`），主柄与弱柄判等写 `owner.weak() == w`；
   - `handle(own) T` 与 `handle T` 均不实现 `Ord` 与 `Hash`（防止句柄失效等价为 `null` 后破坏有序容器与哈希表键不变性）。

---

## 5. 内建登记表（`next/10`）与诊断码（`next/08`）变更清单

### 5.1 `next/10_builtins_registry.md` 登记项

#### 表 1 (`BUILTIN_TYPES`) 新增/更新行（阶段 2 `S2.2` / `S2.3`）：

| 名称 | 状态 | 实施阶段 / 依赖提案 | 展示蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `handle(own) T` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `8B { idx: u32, gen: u32 }` | 唯一所有权主句柄，经 `new handle T { ... }` 创建；析构时自动失效槽位并销毁 `T`；`handle(own)? T` 复用 `idx = u32::MAX` 空位优化 | `next/05 §1–§2` |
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
| `handle T` | `get` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow T ! HandleError` | `—` | `—` | `next/05 §2.3` |
| `handle T` | `get_mut` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `borrow(mut) T ! HandleError` | `—` | `—` | `next/05 §2.3` |
| `handle T` | `is_borrowed` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self)` | `bool` | `—` | `—` | `next/05 §2.2` |
| `handle T` | `eq` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `T` | `(self, other: handle T)` | `bool` | `—` | `—` | `next/05 §1.2` |

### 5.2 `next/08_diagnostics_registry.md` 诊断码调整（零新增诊断码，复用现行码）

本提案**不需要新增诊断码与故障名**，只更新既有项的适用描述：

1. **`E0221_DROP_NOTHING_TO_RELEASE`**：
   - 对弱句柄 `w: handle T`（`TrivialCopy`）写 `drop w` 报 `E0221`（修复建议提示：弱句柄无所有权，应销毁对应的主句柄 `drop owner`）；
   - 对主句柄 `owner: handle(own) T`（`UniqueMove ∧ NeedsDrop`）写 `drop owner` **合法**，立即执行槽位失效与对象析构。
2. **`E0301_REDUNDANT_HANDLE_NULLABLE`**：
   - 保持对弱句柄写 `handle? T` 报 `E0301`（因 `handle T` 已内建 `null`）；
   - 对主句柄写 **`handle(own)? T` 合法**（主柄非空，`handle(own)? T` 为可空主柄，使用 `idx = u32::MAX` 空位优化）。
3. **`E0307_NEW_NOT_CONSTRUCTIBLE` / `E0308_NEW_UNKNOWN_OPTION`**：
   - `new handle T { ... }` 合法并返回 `handle(own) T`；若写 `new handle(own) T { ... }` 报 `E0308_NEW_UNKNOWN_OPTION`（提示直接写 `new handle T`）。
4. **`W0301_BOXED_OPTION_SUSPECT`**：
   - 覆盖 `handle T?` 与 `handle(own) T?`（提示若需可空主柄应写 `handle(own)? T`，若需弱柄直接写 `handle T`）。
5. **`E0345_TYPE_MISMATCH`**：覆盖主柄与弱柄互入（修复建议提示 `.weak()`）。
6. **`E0202_VIEW_INVALIDATION`**：覆盖 §3.1 的主柄位置锁。
7. **`HANDLE_DESTROY_WITH_LIVE_GUARD`**（轻微）：触发条件增加“主柄析构时借用计数非零，对象延迟析构”。

---

## 6. 红队对抗性推演发现的三个规则盲区与修复细则

在结合全内存域最佳实践进行红队对抗性推演（Red-Team Adversarial Dry-Run）时，定位出 3 个跨越 `next/05`、`next/01` 与 `next/04` 的规则盲区，统一由本节固化修复规则：

### 6.1 盲区修复 1：主柄容器 `Vec<handle(own) T>` 多元素并发借用不冻结外层容器

- **问题复现**：
  主柄 `handle(own) Entity` 最典型的归宿是存放在管理器容器 `entities: Vec<handle(own) Entity>` 或 `HashMap<u64, handle(own) Entity>` 中。若 `handle(own) T.get()` 像静态视图方法（`Vec.as_slice`）那样标记 `retView = selfPlace`，则执行第一次借用 `val g1 = entities[i].get_mut()?` 时会将整张 `entities` 表静态置为 `FrozenByView`，导致紧接着借用另一个实体 `val g2 = entities[j].get_mut()?` 在编译期误报 `E0202`！
- **修复规则（写入 `next/05 §2.3` 与 `next/10`）**：
  1. `handle(own) T.get()` 与 `get_mut()` 的 `retView` 统一规定为 `—`（不产生 `Origin` 视图冻结边），允许从同一容器中同时借用任意多个不同实体的 `borrow` / `borrow(mut)` 守卫；
  2. 若 `i == j`（借用同一实体且含写借用），由句柄表项 `table[idx].borrow` 在运行期确定性返回 `HandleError.Borrowed`；
  3. 仅当对同一作用域内的直接局部主柄绑定 `owner: handle(own) T` 在其直接派生的 `g = owner.get()?` 词法存活期内显式写 `drop owner` / `own owner` / 覆写 `owner` 时，按 §3.1 主柄位置锁报编译期错误 `E0202`；其余经容器移除或别名触发的提前销毁由 §3.2 延迟析构协议（表项进入 `Deferred` 状态并记录轻微级诊断 `HANDLE_DESTROY_WITH_LIVE_GUARD`）兜底。

### 6.2 盲区修复 2：开放基于 C15 规范化的弱柄 `handle T` 相等比较（`Eq`）

- **问题复现**：
  在 ECS 实体交互（如 `fn attack(attacker: handle Entity, target: handle Entity)`）、双账户转账或双向链表操作（判断 `node == self.tail`）中，若 `attacker` 与 `target` 指向同一对象，连续调用两次 `.get_mut()?` 会触发 `HandleError.Borrowed`。调用方必须先写 `if attacker == target { return }` 进行自指短路判断。但此前 `P-03` 为防止位模式泄漏 C15 未规范化失效态，将 `handle T` 排除出了 `Eq`，导致无法判等。
- **修复规则（写入 `next/05 §1.2` 与 `next/01 §1.2`）**：
  1. **弱柄 `handle T` 实现内建 `Eq`（支持 `==`、`!=` 与 `.eq()`，并可参与外层 `struct`/`enum` 的自动 `Eq` 合成）**；
  2. **C15 规范化判等语义**：执行 `w1 == w2` 时，先对 `w1` 与 `w2` 分别执行 C15 活性校验与规范化（若 `idx != u32::MAX` 且句柄表项已失效，则将当前弱柄槽位规范化为 `idx = u32::MAX`），随后比较规范化后的 `{ idx, gen }`：
     - 两个空句柄或已失效弱柄比较恒得 `true`（遵守 C15“空值与失效值对用户完全不可区分”）；
     - 两个有效弱柄当且仅当 `w1.idx == w2.idx && w1.gen == w2.gen` 时得 `true`；
     - 主柄 `owner: handle(own) T` 与弱柄 `w: handle T` 判等时，因无隐式退化且 C15 只作用于弱柄（§2.3、36 号 🟡-3），显式写 `if owner.weak() == w`。
  3. **`Hash` 与 `Ord` 仍保持禁止**：因句柄失效后等价于 `null`，若允许 `Hash` 会破坏哈希表键的不变性，故 `handle T` 与 `handle(own) T` 均不实现 `Hash` 与 `Ord`。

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
- **阶段 1（M3 + M4 + `next/01`）**：`S1.6` 已独立验收通过，阶段 1 已收官；当前主线处于阶段 2 预备门禁 `S2.0`；
- **阶段 2（M5 同步存储域：`S2.1` `new stack` $\rightarrow$ `S2.2` `next/05` Handle 与 `borrow`/`rcheck` $\rightarrow$ `S2.3` Arena $\rightarrow$ `S2.4`–`S2.7` GC）**：编译器与 `jrt` 中 `handle T` 的运行期表（`HandleTable`）与语义检查将在 **`S2.2`** 首次实现，Arena 将在 **`S2.3`** 首次实现。

### 8.2 为什么最佳合入时机是 **阶段 2 `S2.2` / `S2.3` 开工前（前置条件满足后）**？

1. **零返工成本（在 `S2.2` / `S2.3` 实现前一次到位）**：
   - 目前编译器仅在 C1 解析器（`rd_parser.ts`）和 `S1.2` 谓词表（`predicates.ts`）中有 `handle T` 与 `arena T` 的静态桩，尚未实现 `S2.2` 的 `HandleTable`、`get()`/`get_mut()` 及 `S2.3` 的 `ArenaTable`；
   - 若在 **`S2.2` 开工前**将 `P-20 v2` 合入规范并同步更新 `grammar-sync`、`predicates.ts`、`next/05` 与 `next/04`，`S2.2` 与 `S2.3` 就能直接按新规则一次性实现编译器静态检查与 `jrt` 运行时，完全避免先实现旧版 `invalidate()` / 冻结 `Vec` 再推倒重改的返工。
2. **合入前置条件（36 号 🟠-1）**：
   - 按 [36 号纸面推演](../tests/36_handle_own_weak_split_dry_run.md) 🟠-1 与附录 A.2，须先由用户裁定析构钩子能力标签（Effect）在推导器中的计入规则（作用域出口、显式 `drop`、覆写、容器/合成析构、泛型与 `dyn`）并同步修订 `core/04` 与推导器，随后同批合入本提案。
3. **跨卷同批落地清单（对齐 36 号 🟠-3，不留双轨语义）**：
   - `next/00`（`RefCtor` 产生式加 `"handle" , [ "(" , "own" , ")" ]` 及 §1.7.1 组合矩阵，跑 `grammar-sync`）；
   - `next/01 §1.2 & §4.3` & `compiler/src/verify/predicates.ts`（拆分 `handle(own) T` / `handle T` 谓词行，开放 `handle T` 的 C15 规范化 `Eq`）；
   - `core/00`（A10、A11、A15、A16 及 §5.2 C15 中涉及句柄销毁与观测等价的表述同步更新为主柄析构 + 弱柄观测）；
   - `core/02`（§3.2 合成析构涵盖 `handle(own) T` 成员，§4.3 窄化锁涵盖 §3.1 主柄位置锁）；
   - `core/04`（§7 轻微级定义补入“延迟析构导致资源释放后移”，更新 `HANDLE_DESTROY_WITH_LIVE_GUARD` 触发条件及析构钩子效果规则）；
   - `core/05 §6 & §8`（同步更新 Arena 切片规则与 Handle 主柄/弱柄模型）；
   - `next/03 §3.2 & §12`（主柄与弱柄在复合根、域结束 6 步序列中的角色对齐）；
   - `next/04`（联动 `P-07 §3.2`，以 `arena []T` / `arena('a) []T` 取代冻结 `Vec`，使全部 `ArenaStorable` 结构体保持 `TrivialCopy` 并支持 `arena(mut)`）；
   - `next/05`（全卷按主柄 `handle(own) T` + 弱柄 `handle T` + `Deferred` 延迟析构协议 + 容器多元素借用不冻结 + C15 `Eq` 改写，移除 `invalidate()`）；
   - `next/08` & `next/10`（更新 `E0221`/`E0301`/`E0308`/`W0301` 描述与 `handle(own) T`、`handle T`、`arena []T` 表项，跑 `diag-sync`、`builtin-sync`）；
   - 35 号公理语料（`A10-P1`、`A11-N1`、`A11-N2` 等）与 `spec_corpus` 中涉及 `handle` / `arena` 的用例。

### 8.3 建议落地步骤（合入 Checklist）

| 步骤 | 时间节点 | 动作 |
| :---: | :--- | :--- |
| **Step 1** | **当前（提案评审与 🟠-1 裁定）** | 用户审阅并拍板本提案（`P-20 v2`）及 36 号 🟠-1（析构钩子能力标签推导规则）。 |
| **Step 2** | **`S2.2` 开工前** | 按 §8.2 第 3 条跨卷清单同批修订 `core/00, 02, 04, 05`、`next/00, 01, 03, 04, 05, 08, 10` 及 35 号语料，运行 `grammar-sync`、`diag-sync`、`builtin-sync` 确保 E1–E4 真值源门禁全绿。 |
| **Step 3** | **阶段 2 切片 `S2.2` / `S2.3`** | 在编译器与 `jrt` 中按 `handle(own) T` + `handle T` + `Deferred` 延迟析构实现 `S2.2`，按 `arena []T` 实现 `S2.3`，翻转 `spec_corpus` 与 35 号语料并完成运行级验证。 |
| **Step 4** | **阶段 2 末 `S2.8`** | 随阶段 2 独立复验通过，将 `next/04`、`next/05` 正式升格为“现行”。 |

---

## 附录 A：独立复审（2026-11-02，针对 v2）

> **复审对象**：P-20 v2 全文与 [36 号纸面推演](../tests/36_handle_own_weak_split_dry_run.md)
> **复审方式**：逐条核对前次评审问题、类型与析构规则、公理推导及跨卷落地清单
> **结论**：**有条件通过（CONDITIONAL PASS）**。核心设计与 36 号推导链成立，未发现新的 🔴；36 号 🟠-1 经独立核对属实，须先由用户裁定并与规范同批落地，在此之前不得合入 P-20。

### A.1 前次问题与核心规则复核

1. **隐式退化已取消**：主柄与弱柄为不同类型，双向均须显式转换；`new handle T` 返回 `handle(own) T`，弱柄只能经 `.weak()` 派生，消除了临时主柄静默析构等风险。
2. **所有权与析构边界完整**：主柄为 `UniqueMove ∧ NeedsDrop`，弱柄为 `TrivialCopy ∧ ¬NeedsDrop`；主柄位置锁、弱柄禁 `drop`、容器持有与级联析构的职责一致。
3. **延迟析构协议闭合**：主柄析构先递增 `gen`，阻止新 guard；有存活 guard 时进入 `Deferred`，最后一个 guard 归还后恰好析构一次。域结束的工作集、跳过与 `Drained` 后静默忽略规则能够衔接，不产生二次析构。
4. **公理关系成立**：A9/A10 的 guard 见证、A11 的两段死亡、A13 的出口释放、A15 的静态优先与运行期兜底、A16 的强边守恒均与主柄/弱柄拆分兼容。
5. **前次指出的配套规则已补入**：容器内不同主柄借用不冻结整个容器、C15 规范化 `Eq`、弱柄空值语义以及延迟析构的纤程位置均有明确条文。

### A.2 合入前置：36 号 🟠-1

P-20 §3.2 假定析构钩子的能力标签“按主柄析构点计入”，但现行 Effect 推导并未计入析构钩子的效果。36 号给出的作用域出口与显式 `drop` 两个 `IO` 钩子实测均为零诊断，证明这不是措辞问题，而是现存的 `E0204` 漏报。

该缺陷并非 P-20 新引入，但 P-20 增加了 guard 归还点触发析构的路径，使“效果在哪个源码位置计入”成为必须明确的规则。复审不代替用户选择实现方案；须先裁定钩子效果的归属与覆盖范围（含作用域出口、显式 `drop`、覆写、容器/合成析构、泛型与 `dyn`），再同步修订 core/04、相关候选卷、推导器及正反例。**在此之前，本提案只能视为设计复审通过，不能视为已具备合入条件。**

### A.3 非阻塞修订项（已在 v2 合并整理中同步修正）

1. §5.2 标题列为 `E0307_NEW_NOT_CONSTRUCTIBLE`，正文实际描述 `E0308_NEW_UNKNOWN_OPTION`；应统一标题，避免诊断码错引。（**已修正**）
2. §2.2 称 `handle` 与 `own` 都是全局保留字不准确；`handle` 是上下文关键字，应按 next/00 的关键字分类改写。（**已修正**）
3. §8.1、§8.2 仍写“当前处于 S1.6 / 等待 S1.6 复验”，而 S1.6 已独立验收通过；合入时应更新阶段状态。（**已修正**）
4. 36 号 🟠-3 的跨卷改写清单是强制落地项，尤其不得遗漏 core/00、core/02、core/04、core/05 与 next/03；不得只改 next/05 和生成物而形成双轨语义。（**已纳入 §8.2 第 3 条与 §8.3 Step 2**）

### A.4 复审边界

本结论只确认规范设计与纸面推导，不替代 S2.2 的编译器/`jrt` 实现验收。主柄析构撞 guard、`Deferred`、严格模式、跨纤程归还、域结束级联与恰好一次析构仍须以运行级正反例闭环。
