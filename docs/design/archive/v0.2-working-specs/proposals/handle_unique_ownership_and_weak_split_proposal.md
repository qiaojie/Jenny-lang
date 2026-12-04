# Jenny 语言 `handle(own) T` 唯一所有权主柄、`handle T` 默认弱柄分离与存储域规则盲区修复提案（P-20）

> **提案编号**：P-20
> **状态（2026-11-17 核对）**：**已合入并落地**：`S2.2-0` 规范合入已于 2026-11-12 验收（[报告](../../../../tests/2026-11-12_s2_2_0_acceptance.md)）；实现随 `S2.2`，2026-11-17 带已知项准出（[报告](../../../../tests/2026-11-17_s2_2_exit_fixes_2_acceptance.md)）。下一行是此前的状态记录。
> **状态（2026-11-12 合入）**：**已合入规范**（`S2.2-0`，自检通过，待独立验收）：`next/05`、`core/00`、`core/01`～`core/05`、`next/00`、`next/01`、`next/02`、`next/03`、`next/04`、`next/06`、`next/08`、`next/10`、`runtime/03` 已按“正文 + 附录 F（不一致以附录 F 为准）”同批改写，`handle` / `borrow` 仍由 `E0109` 门禁拦截（门禁随 `S2.2-1` 放开）；落点对照表见[任务日志](../../../../log/tasks/T-20261111-s2-2-0-p20-spec-landing.md)。本提案正文不回改，下一行起为此前的状态记录。
> **状态（2026-11-11 拍板）**：**已整案拍板，待 `S2.2-0` 合入规范**（`v3.1` + 附录 F）：[拍板前终检报告](../../../../tests/2026-11-11_p20_precheck_report.md) 的 A 类阻断项 `P20-R1`～`R7` 与 B 类建议 `P20-R8`～`R11` 已于 2026-11-11 由用户裁定（见文末**附录 F**与终检报告 §7）；不在提案正文上重复回改，由批次 2B（`S2.2-0`）同批落入 `next/05`、`core/00` 等规范卷。下一行是此前的核对记录。
> **状态（2026-11-10 核对）**：**独立复验通过，待合入**（`v3.1`）：评审裁定已全部定（[评审报告](../../../../tests/2026-11-02_stage2_proposals_review.md) §6、§7.7），未见整案拍板记录；归批次 2B，须在 S2.2 前合入 next/05、core/00 等卷（截至 2026-11-10 尚未合入，next/05 里没有 `handle(own)`）。合入前须用户确认。下一行是此前的状态记录。
> **状态**：独立复验通过，待合入（`v3.1`，2026-11-02 修复附录 C 的 R1，复验见附录 E；`v3` 同日按[补充评审](../../../../tests/2026-11-02_stage2_proposals_review.md) §7 修订；`v2` 同日修订，v1 同日起草）
> **v2 用户裁定（2026-11-02）**：① 取消 `handle(own) T` 到 `handle T` 的隐式退化，一律写 `.weak()`；② 主柄析构时遇存活 guard 记**轻微级**诊断事件（`HANDLE_DESTROY_WITH_LIVE_GUARD`），对象析构延迟到 guard 全部归还（`Deferred`），不打断程序逻辑。
> **v3 用户裁定（2026-11-02）**：③ 析构钩子的效果计入持有该值的函数（§3.4，36 号 🟠-1）；④ 接受弱柄 `Eq` 的单调跳变（§6.2）；⑤ `arena []T` 取代冻结 `Vec` 从本提案拆出，归 [P-07 §3.3](./compile_time_spin_and_syntax_tail_proposal.md)，单独合入。
> **合入前置**：[36 号](../../../specs/tests/36_handle_own_weak_split_dry_run.md)推演已独立复审（附录 A，针对 v2）；[37 号](../../../specs/tests/37_p20_v3_arena_slice_delta_dry_run.md)增量推演已独立复审（附录 A），R1 修复已通过增量复验（附录 E）。
> **作者**：Jenny 语言联合设计组
> **关联规范卷**：
> - [`docs/design/specs/next/05_handle_and_runtime_borrow.md`](../specs/next/05_handle_and_runtime_borrow.md)（Handle 与运行期借用主卷）
> - [`docs/design/specs/next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md)（§1.7 引用类型构造器与附录 A `HandleType` 文法）
> - [`docs/design/specs/next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md)（§1.2 `Eq` 规则与 §4.3 六大类型谓词封闭表 K-2）
> - [`docs/design/specs/next/08_diagnostics_registry.md`](../specs/next/08_diagnostics_registry.md)（诊断码表：`E0221`、`E0301`、`W0301`）
> - [`docs/design/specs/next/10_builtins_registry.md`](../specs/next/10_builtins_registry.md)（第四单一真值源：`handle(own) T`、`handle T` 与内建方法登记）
> - [`docs/design/specs/core/02_ownership_and_borrowing.md`](../specs/core/02_ownership_and_borrowing.md)（§2.2 唯一移动语义与 §3.4 `drop` 规则）
> - [`docs/design/specs/core/05_storage_classes.md`](../specs/core/05_storage_classes.md)（§6 Arena 卡片与 §8 句柄卡片）
> - [`docs/design/specs/core/00_memory_model.md`](../specs/core/00_memory_model.md)（A9、A10、A11、A15）
> - [`docs/design/specs/core/04_errors_and_effects.md`](../specs/core/04_errors_and_effects.md)（§5 析构钩子效果、§7 轻微级定义）
> - [`docs/design/specs/next/03_gc_and_managed_heap.md`](../specs/next/03_gc_and_managed_heap.md)（§3.2 复合根、§12 域结束）
> **建议合入阶段**：**阶段 2 切片 `S2.2`（Handle 统一句柄表）开工前**（详见 §8 阶段评估与落地路线）

---

## 1. 背景与问题陈述（Motivation）

在现行候选规范 [`next/05_handle_and_runtime_borrow.md`](../specs/next/05_handle_and_runtime_borrow.md) 中，`handle T` 被设计为无主的 `TrivialCopy` 类型（`8B { idx: u32, gen: u32 }`），所有句柄副本平权，对象销毁必须通过手动调用 `h.invalidate() -> void ! HandleError` 完成。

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

在 [`next/00_syntax_and_control_flow.md`](../specs/next/00_syntax_and_control_flow.md) §1.7 与附录 A 中，将 `HandleType` 扩展为与 `GcType`、`BorrowType` 同构的可选括号修饰形态：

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

旧方案中 `handle T` 无词法根，`next/05 §6` 认为“Handle 通道的对象无词法根，条件 5（静态知识存在处不许 fallback）永不触发”。引入主柄后，主柄所在的位置可以静态命名，条件 5 对它生效。

**主柄位置锁**（新增规则，机制同 core/02 §4.3 窄化锁的路径规则）：

1. **何时加锁**：经主柄取 guard 并绑定时（`val g: borrow T = <路径>.get()?`），`g` 持有该路径的锁，直到 `g` 死亡。`borrow T` 不是视图，不走 `Origin` 追踪，这是新增规则，不是 `retView` 的推论；
2. **什么是路径**：局部绑定、形参及其字段路径，不经动态下标、不经解引用。判定范围是**同一函数**，与块的嵌套无关；
3. **拦截**：锁存活期间，对该路径或其**持有前缀**做 `drop`、`own` 移交、覆写，报 **`E0202_VIEW_INVALIDATION`**。这三种操作必然销毁或移走主柄；
4. **作用域出口无冲突**：`g` 声明在主柄之后时，按 core/02 §3.2 的 LIFO 次序 `g` 先析构；声明在主柄之前的 guard 槽（`var g: borrow T? = null` 后赋值）比主柄长寿，赋值报 `E0202`。条件赋值按“可能持有”处理；
5. **不拦截，走 §3.2**：
   - **动态下标与容器方法**：`v[i].get()?` 不加锁，所以 `v.push`、`v[j].get_mut()`、`v.clear()` 都不报静态错误（§6.1）；
   - **`mut` 传递**：`reset(mut s)`、`self.touch()`（`mut self`）。被调方是否销毁主柄不可判，且 guard 指向句柄表项，不会悬垂。这与 next/05 A-12 对普通对象通道的 `mut` 规则不同，那里 `mut` 可能搬移缓冲区，这里不会；
   - **没有绑定的 guard**：临时 guard，经弱柄取的 guard，`@safe` 逃逸的 guard，经函数返回的 guard，以及已移交出本函数的 guard。

```jenny fragment
val g: borrow T = self.owner.get()?
self.owner = new handle T { v: 1 }   // E0202：覆写被锁路径

val h: borrow T = pair.owner.get()?
consume(own pair)                    // E0202：移走持有前缀

val k: borrow T = v[i].get()?
v.clear()                            // 合法：动态下标不加锁，撞 guard 时走 §3.2
```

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
- 钩子在 guard 归还点运行，可能位于另一个包的函数里。能力标签按**主柄析构点**计入推导集，归还点不重复计入（§3.4）；
- 生产配置下只记录（同类合并、限频），需要靠严格模式或诊断审计发现。
- 延迟析构在归还 guard 的纤程上运行，钩子不应依赖 `FiberLocal`（36 号 🟠-2）；
- 观测规范化（C15）只作用于弱柄，主柄不写回 `null`（36 号 🟡-3）。

### 3.3 查询 API：`is_borrowed()`

`h.is_borrowed(self) -> bool`（主柄与弱柄都提供）：

- 主柄：返回 `table[idx].borrow != 0`；
- 弱柄：句柄有效且 `borrow != 0` 返回 `true`；为空或已失效（触发 C15 规范化）返回 `false`。

需要在析构前主动避开延迟的代码写 `if !owner.is_borrowed() { drop owner }`。句柄表域私有、单线程串行，两步之间没有交错。

> **移除 `invalidate()`**：由主柄自动析构与 `drop owner` 取代。v1 的 `try_drop()` 随之删除：`drop` 不再有失败路径，不需要“可能失败的析构”。

### 3.4 析构钩子的效果（2026-11-02 用户裁定，36 号 🟠-1）

现行编译器不把析构钩子计入效果推导，core/04 §5 也没有这条规则：lib 授予 `IO`、根包授予 `[]` 时，持有 `lib.Res` 的函数零诊断，但钩子确实执行 `IO`。这是阶段 1 就存在的 `E0204` 漏报，主柄让它更容易发生。本节写入 core/04 §5，与 P-20 同批落地。

**规则：一个析构点等于一次对 `DropEff(T)` 的调用。**

```text
DropEff(T) =
  Effects(T.drop) ∪ ⋃ DropEff(成员)   T 定义了钩子
  ⋃ DropEff(成员)                     struct、enum、元组、[N]T、T?
  DropEff(U)                          heap U、Vec<U> 等独占容器，handle(own) U
  ∅                                   其余（TrivialCopy、视图、handle U、gc(weak) U、String、
                                      gc U、shared(m) U、擦除类型、borrow T、BumpArena）
```

递归类型与钩子体一起取最小不动点，与 §5.1 的调用图同口径。

**计入点**（并入外围函数的推导集）：

| # | 析构点 | 说明 |
| :-: | :--- | :--- |
| 1 | 受控出口 | 任一条离开绑定或临时值作用域的控制流边上，σ 未处于 `Moved`。按控制流判定，不按语句列举：块尾、`return`、`?`、直接 `raise` 与再抛、`break`、`continue`、循环迭代回边、`catch` 分支出口都算，只有下面“不计入”写明的路径除外 |
| 2 | `drop x` | |
| 3 | 覆写 | `x = v`、`s.f = v`、`v[i] = e` 的旧值 |
| 4 | 内建容器方法 | next/10 的契约列标记 `drops(T)` 的方法（`clear`、`truncate`、不返回元素的移除）。元素可能 `NeedsDrop` 的容器，其 `mut self` 方法必须写明 `drops(T)` 或 `drops(—)`，漏写由 `builtin-check` 拒绝（37 号 🟠-3） |
| 5 | 泛型 | `T` 未定时在摘要记 `dropCalls: [T]`，实例化时按 `DropEff(具体类型)` 并入调用方，与 `boundCalls` 同构 |
| 6 | 释放点不可追踪的构造 | `new gc`、`new shared`、擦除为 `heap dyn` / `gc dyn`、构造 `heap fn` / `gc fn`：被包裹类型或捕获值的 `DropEff` 在**构造点**并入，与“擦除点并入”和闭包的责任归属同理 |
| 7 | `@tls static` | 声明包的 `allow_effects` 须包含其 `DropEff`，违者报在声明处；全局 `static` 永不析构，不计 |

**跨包**：等同于调用钩子。`DropEff` 中的能力标签适用 core/04 §5.1 的两道门禁，门禁 1 取持有方到提供该类型的直接依赖的边。私有成员的钩子也算，所以 `DropEff` 作为类型摘要进 `.jnsum`。公开类型的 `DropEff` 属于模块对外契约，变化要出现在蓝图摘要差分中。

**不计入**（登记为已接受边界）：

- **故障与取消展开路径**：这些路径上的析构不单独计入。否则任何持有带钩子值的函数都要按“可能展开”全部计入，正常路径上已转移所有权的函数也不例外。这项豁免只含 core/04 §7 的故障和 next/02 §1.4 的取消，错误通道（`raise`、`?`）不算展开，按第 1 行计入；
- **guard 归还点的延迟析构**：主柄析构点已计入（§3.2）；
- **域结束工作集**：主柄的持有者已按上表计入。

这些路径的程序级能力集合不变（根包经依赖边已授予），只是单个包的账目不含这次执行。

---

## 4. 类型谓词封闭表（组件 `K-2`）与存储域交互

在 [`next/01_traits_and_generics.md`](../specs/next/01_traits_and_generics.md) §4.3 的六大类型谓词封闭表与 `Send`/`Sync` 表中，将原单一 `handle T` 行拆分为 `handle(own) T` 与 `handle T` 两行：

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
   - `handle T` 实现基于 C15 观测规范化的内建 `Eq`（支持 `==`、`!=` 与 `.eq()`）；
   - `handle(own) T` 不实现 `Eq`，主柄与弱柄判等写 `owner.weak() == w`；
   - `handle(own) T` 与 `handle T` 均不实现 `Ord` 与 `Hash`（防止句柄失效等价为 `null` 后破坏有序容器与哈希表键不变性）。

---

## 5. 内建登记表（`next/10`）与诊断码（`next/08`）变更清单

### 5.1 `next/10_builtins_registry.md` 登记项

#### 表 1 (`BUILTIN_TYPES`) 新增/更新行（阶段 2 `S2.2`）：

| 名称 | 状态 | 实施阶段 / 依赖提案 | 展示蓝图文件 | 内建类别 (`kind`) | 所有权分类 (`ownership`) | 布局概要 (`layout`) | 编译器内建约束 | 定义处 |
| :--- | :---: | :---: | :--- | :--- | :--- | :--- | :--- | :--- |
| `handle(own) T` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `8B { idx: u32, gen: u32 }` | 唯一所有权主句柄，经 `new handle T { ... }` 创建；析构时自动失效槽位并销毁 `T`；`handle(own)? T` 复用 `idx = u32::MAX` 空位优化 | `next/05 §1–§2` |
| `handle T` | `vnext` | 阶段 2 (`S2.2`, `P-20`) | `domains.jni` | `ref_ctor` | `TrivialCopy` | `8B { idx: u32, gen: u32 }` | 默认弱语义句柄，经 `owner.weak()` 派生；内建 `null`（`idx = u32::MAX`）与 C15 观测规范化；支持 C15 规范化 `Eq`；禁止 `handle? T`（`E0301`）与 `drop`（`E0221`） | `next/05 §1–§2` |
| `borrow T`, `borrow(mut) T` | `vnext` | 阶段 2 (`S2.2`) | `domains.jni` | `ref_ctor` | `UniqueMove ∧ NeedsDrop` | `实现定义 (TreeOnly)` | 运行期读写借用守卫，析构时自动解锁表项或根对象借用计数 | `next/05 §4` |

#### 表 4 (`BUILTIN_METHODS`) 新增/更新行（阶段 2 `S2.2`）：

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
8. **`E0204_EFFECT_GRANT_VIOLATION`**：覆盖析构点（§3.4），诊断要指出析构点和钩子所在的类型。

---

## 6. 红队推演发现的规则盲区与修复

结合全内存域最佳实践做红队推演时发现三处规则盲区。§6.1、§6.2 在本提案修复，§6.3 已拆出。

### 6.1 主柄容器 `Vec<handle(own) T>` 的多元素借用不冻结容器

- **场景**：主柄的典型归宿是管理器容器 `entities: Vec<handle(own) Entity>`。若 `get()` / `get_mut()` 像 `Vec.as_slice` 那样标记 `retView = selfPlace`，或把动态下标算作 §3.1 的路径，`val g1 = entities[i].get_mut()?` 就会冻结整张表，紧接着的 `entities[j].get_mut()?` 误报 `E0202`。
- **规则（写入 `next/05 §2.3` 与 `next/10`）**：
  1. `handle(own) T.get()` 与 `get_mut()` 的 `retView` 统一为 `—`，不产生 `Origin` 视图冻结边，可从同一容器同时借用多个不同实体；
  2. `i == j` 且含写借用时，由表项 `table[idx].borrow` 在运行期确定性返回 `HandleError.Borrowed`；
  3. 静态拦截的范围由 §3.1 主柄位置锁规定：动态下标不算路径。guard 指向句柄表项，不指向容器缓冲区，所以容器扩容、移除都不会使它悬垂，提前销毁由 §3.2 兜底。
- **只读宿主不传递到句柄对象**：`get_mut(self)` 的接收者是只读形式，`fn f(v: Vec<handle(own) T>)` 也能经主柄写对象。`.weak().get_mut()` 本来就能绕过，要求 `mut` 没有意义。

### 6.2 开放弱柄 `handle T` 基于 C15 规范化的 `Eq`

- **场景**：ECS 实体交互（`fn attack(attacker: handle Entity, target: handle Entity)`）、双账户转账、双向链表（`node == self.tail`）中，若两个句柄指向同一对象，连续两次 `get_mut()?` 会得到 `HandleError.Borrowed`。调用方需要先写 `if attacker == target { return }`。现行 next/01 §1.2 与 P-03（`P03A-B1`）因“失效后相等随时间跳变”禁止 `handle T` 的 `Eq`，所以无法判等。
- **规则（写入 `next/05 §1.2` 与 `next/01 §1.2`）**：
  1. `handle T` 实现内建 `Eq`（支持 `==`、`!=`、`.eq()`，可参与外层 `struct` / `enum` 的自动 `Eq` 合成）；`handle(own) T` 不实现；
  2. **判等语义**：`w1 == w2` 先按 C15 分别校验并规范化两个操作数（next/05 §1.2 第 2 条已为此预留），再比较 `{ idx, gen }`：
     - 空句柄或已失效弱柄之间恒得 `true`；
     - 两个有效弱柄当且仅当 `idx`、`gen` 都相同时得 `true`；
     - 主柄与弱柄判等写 `owner.weak() == w`；
  3. **稳定性（2026-11-02 用户裁定接受）**：`Eq` 的等价关系只在同一时刻成立。两个不等的有效弱柄都失效后变为相等；跳变单调，只从 `false` 变为 `true`。next/01 §1.2 三大数学契约第 ① 条要写明这一例外，自动合成的 `Eq` 继承它。依赖“元素两两不等”的线性结构不得假设它长期成立；
  4. **域结束**：next/05 §2.2.1 第 6 条的 `Drained` 操作列表增加 `==`、`is_borrowed`、`.weak()`，不访问已释放存储；`Drained` 后全部弱柄都相等；
  5. **`Hash` 与 `Ord` 仍然禁止**；`gc(weak) T` 不随之开放 `Eq`，它的语义由 next/03 规定，三合一同构表写明这一差异。

### 6.3 `arena []T` 取代冻结 `Vec`（已拆出）

已移到 [P-07 §3.3](./compile_time_spin_and_syntax_tail_proposal.md)，作为批次 2B′ 单独合入。原因是它取消了整个“非平凡 arena 对象”类别，并依赖先修复 `arena(mut)` 的别名写（补充评审 S3）。本提案不依赖它。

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

对照 [`docs/plan/next_full_implementation_plan.md`](../../../../plan/next_full_implementation_plan.md)：
- **阶段 1（M3 + M4 + `next/01`）**：`S1.6` 已独立验收通过，阶段 1 已收官；当前主线处于阶段 2 预备门禁 `S2.0`；
- **阶段 2（M5 同步存储域：`S2.1` `new stack` $\rightarrow$ `S2.2` `next/05` Handle 与 `borrow`/`rcheck` $\rightarrow$ `S2.3` Arena $\rightarrow$ `S2.4`–`S2.7` GC）**：编译器与 `jrt` 中 `handle T` 的运行期表（`HandleTable`）与语义检查将在 **`S2.2`** 首次实现。

### 8.2 为什么最佳合入时机是 **阶段 2 `S2.2` 开工前（前置条件满足后）**？

1. **零返工成本（在 `S2.2` 实现前一次到位）**：
   - 目前编译器仅在 C1 解析器（`rd_parser.ts`）和 `S1.2` 谓词表（`predicates.ts`）中有 `handle T` 的静态桩，尚未实现 `S2.2` 的 `HandleTable`、`get()` / `get_mut()`；
   - 在 **`S2.2` 开工前**合入并同步 `grammar-sync`、`predicates.ts`、`next/05`，`S2.2` 就能直接按新规则实现，避免先实现旧版 `invalidate()` 再推倒重改。
2. **合入前置条件**：
   - [37 号](../../../specs/tests/37_p20_v3_arena_slice_delta_dry_run.md)增量推演通过独立复审；
   - §3.4 属于现行 core/04 与编译器，须和推导器、正反例同批落地，不能只改文本。
3. **跨卷同批落地清单（对齐 36 号 🟠-3，不留双轨语义）**：
   - `next/00`（`RefCtor` 产生式加 `"handle" , [ "(" , "own" , ")" ]` 及 §1.7.1 组合矩阵，跑 `grammar-sync`）；
   - `next/01 §1.2 & §4.3` & `compiler/src/verify/predicates.ts`（拆分 `handle(own) T` / `handle T` 谓词行，开放 `handle T` 的 C15 规范化 `Eq`）；
   - `core/00`（A10、A11、A15、A16 及 §5.2 C15 中涉及句柄销毁与观测等价的表述同步更新为主柄析构 + 弱柄观测）；
   - `core/02`（§3.2 合成析构涵盖 `handle(own) T` 成员，§4.3 窄化锁涵盖 §3.1 主柄位置锁）；
   - `core/04`（§4 的析构一句补上 `raise`，现文只写 `?` 与 `catch`；§5 写入 §3.4 的 `DropEff` 规则；§7 轻微级定义补入“资源释放延后”，更新 `HANDLE_DESTROY_WITH_LIVE_GUARD` 触发条件）；
   - `verify/effect_inferencer.ts` 与 `.jnsum`（`DropEff`、`dropCalls`），语料补 §3.4 正反例；
   - `core/05 §8`（Handle 主柄/弱柄模型）；
   - `next/03 §3.2 & §12`（主柄与弱柄在复合根、域结束 6 步序列中的角色对齐）；
   - `next/05`（全卷按主柄 `handle(own) T` + 弱柄 `handle T` + 主柄位置锁 + `Deferred` 延迟析构协议 + 容器多元素借用不冻结 + C15 `Eq` 改写，移除 `invalidate()`）；
   - `next/08` & `next/10`（更新 `E0202`/`E0204`/`E0221`/`E0301`/`E0308`/`E0345`/`W0301` 描述与 `handle(own) T`、`handle T` 表项，`drops(T)` 契约标记，跑 `diag-sync`、`builtin-sync`）；
   - 35 号公理语料（`A10-P1`、`A11-N1`、`A11-N2` 等）与 `spec_corpus` 中涉及 `handle` 的用例，P-03 的 `handle T` 无 `Eq` 反例翻转。

### 8.3 建议落地步骤（合入 Checklist）

| 步骤 | 时间节点 | 动作 |
| :---: | :--- | :--- |
| **Step 1** | ✅ 已完成 | 增量复验 R1 修复（附录 E）。 |
| **Step 2** | **`S2.2` 开工前** | 按 §8.2 第 3 条跨卷清单同批修订 `core/00, 02, 04, 05`、`next/00, 01, 03, 05, 08, 10`、推导器及 35 号语料，运行 `grammar-sync`、`diag-sync`、`builtin-sync`，回归全绿。 |
| **Step 3** | **阶段 2 切片 `S2.2`** | 在编译器与 `jrt` 中按 `handle(own) T` + `handle T` + `Deferred` 延迟析构实现 `S2.2`，翻转 `spec_corpus` 与 35 号语料并完成运行级验证。 |
| **Step 4** | **阶段 2 末 `S2.8`** | 随阶段 2 独立复验通过，将 `next/05` 升格为“现行”。 |

---

## 附录 A：独立复审（2026-11-02，针对 v2）

> v3 之前的记录，保留原文。其中“🟠-1 待裁定”已由 v3 裁定；对 §6 的结论已被[补充评审](../../../../tests/2026-11-02_stage2_proposals_review.md) §7 取代。

> **复审对象**：P-20 v2 全文与 [36 号纸面推演](../../../specs/tests/36_handle_own_weak_split_dry_run.md)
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

## 附录 B：v3 修订记录（2026-11-02）

| 补充评审项 | 处置 |
| :--- | :--- |
| S1：位置锁比 A15 窄 | §3.1 改按路径判定，§6.1 第 3 条不再单独定义范围 |
| S2：翻转现行 `Eq` 禁令且不稳定 | 用户裁定接受，§6.2 第 3 条写明 |
| §6.2 Minor | 动机改正，补 `Drained`、`handle(own)` 无 `Eq`、`gc(weak)` 差异 |
| §6.3（S3–S7） | 拆到 P-07 §3.3 |
| 36 号 🟠-1 | 用户裁定计入，新增 §3.4 |

---

## 附录 C：独立复审（2026-11-02，针对 v3）

> **复审对象**：P-20 v3、37 号增量推演及 v2 复审遗留项
> **结论**：**需修订后通过（0 Blocker / 1 Major / 0 Minor）**。主柄/弱柄模型与 v3 的三项核心修订均成立；§3.4 的直接 `raise` 出口未闭合，修正并补推演前暂不将本版作为完整合入依据。

### C.1 上轮问题复核

1. **主柄位置锁已按路径重写**：字段路径、持有前缀、跨块与可能持有的赋值均有规则；动态下标、临时 guard 和 `mut` 传递交运行期，与 `Deferred` 的安全性分工一致。
2. **弱柄 `Eq` 的语义已写全**：主柄不参与 `Eq`，弱柄先规范化再比较；单调跳变、合成 `Eq`、`Drained` 和 `gc(weak)` 差异均已明确。该时间变化已获用户裁定，不再作为缺陷。
3. **`DropEff` 的主体归因成立**：正常持有、`drop`、覆写、白盒容器、泛型 `dropCalls`、不可追踪释放点的构造侧归因以及 `.jnsum` 摘要能够覆盖前次反例；故障/取消、guard 归还和域结束不重复计入的边界也已写明。
4. **v2 文书问题已全部关闭**：诊断码标题、`handle` 的上下文关键字身份、阶段状态及跨卷清单均已修正。
5. **拆分边界正确**：`arena []T` 已移入 P-07 §3.3，本提案不再依赖 Arena 改写。

### C.2 Major R1：直接 `raise` 的析构效果未明确计入

§3.4“计入点”第 1 行列出作用域出口、`return`、`?`、`break`，但没有明确列入直接 `raise`；37 号 H1–H22 也没有该场景。直接 `raise` 是受控错误出口，不是 §3.4 豁免的故障或取消展开，仍会按 LIFO 析构存活局部：

```jenny fragment
fn fail() -> i64 ! MyError {
    val r: Res = Res { v: 1 }   // Res.drop 含 IO
    raise MyError.Failed       // 此处执行 Res.drop
}
```

若实现按当前列举漏掉该点，根包仍可在未授予 `IO` 时经 `raise` 执行钩子，形成与 36 号 🟠-1 同类的 `E0204` 漏报。

**修订要求**：将第 1 条改为覆盖全部非故障、非取消的控制流出口，显式列入直接 `raise` / 再抛、`return`、`?`、`break`、`continue` 与循环迭代回边；同批核对 core/04 §4 对 `raise` 的析构表述。37 号至少增加直接 `raise` 和 `continue` 两个场景，二者均须计入 `DropEff`。

### C.3 复审结论与边界

R1 是局部规则缺口，不推翻主柄/弱柄、位置锁、弱柄 `Eq` 或 `DropEff` 的归因方案。修订 §3.4 并增量复验后即可通过，无需重开其他部分。本复审仍不替代 S2.2 的静态诊断与 `jrt` 运行级验收。

## 附录 D：v3.1 修订记录（2026-11-02）

| 项 | 处置 |
| :--- | :--- |
| R1：直接 `raise` 未计入 | §3.4 第 1 行改为按控制流边判定，不再逐句列举；展开豁免写明不含错误通道 |
| core/04 §4 核对 | 现文“`?` 与 `catch` 在词法块出口同样触发 LIFO 级联析构”漏了 `raise`。A13“每种出口”已覆盖，实现也正确（37 号附录 B），属措辞缺口，列入 §8.2 第 3 条同批修订 |

---

## 附录 E：R1 修复独立复验（2026-11-02，针对 v3.1）

> **复验对象**：§3.4 受控出口与展开豁免、37 号附录 B
> **结论**：**通过（PASS）**。附录 C 的 Major R1 已关闭，未发现新的 Blocker 或 Major；P-20 v3.1 可作为批次 2B 的合入文本。

1. 第 1 行已改为按“离开作用域的控制流边”判定，语句名仅作示例，消除了继续逐个补出口名的结构性缺口。
2. 直接 `raise`、再抛、`break`、`continue`、循环回边与 `catch` 出口均明确计入；σ 已为 `Moved` 的值不计，与既有所有权状态一致。
3. 豁免已明确只含故障与取消，错误通道 `raise` / `?` 被排除在豁免之外，不会再把受控错误误归为故障展开。
4. 独立复跑 37 号 H23–H26 的钩子探针，四个出口均触发预期的 `INDEX_OUT_OF_BOUNDS`，证明这些路径实际执行析构；这与纸面计入结论一致。`E0204` 的静态实现仍留待合入切片验证。
5. core/04 §4 的 `raise` 措辞缺口已进入 §8.2 同批清单，落地时不得遗漏。

37 号 H27 的探针措辞另有一项 Minor，不影响本条规则或本提案通过结论。

---

## 附录 F：拍板前终检裁定与整案拍板记录（2026-11-11）

> **依据**：[`T-20261111-s2-1c-t8-p20-precheck` 终检报告](../../../../tests/2026-11-11_p20_precheck_report.md)（§5 集中裁定单、§7 用户裁定记录）及 [`S2.1c` T7/T8 独立验收报告](../../../../tests/2026-11-11_s2_1c_t7_t8_acceptance.md) §2。
> **结论**：用户于 2026-11-11 拍板 A 类阻断项 `P20-R1`～`R7` 与 B 类随案项 `P20-R8`～`R11`（见下表提要，完整条文以[终检报告 §7](../../../../tests/2026-11-11_p20_precheck_report.md#7-用户裁定记录2026-11-11) 为准），**`P-20 v3.1` 完成整案拍板**。本提案 §1～§8 历史正文不再回改，`S2.2-0`（[阶段 2 并入计划](../../../../plan/stage2_proposal_integration_plan.md) 批次 2B）合入规范时必须同批落实以下裁定：

1. **`P20-R1`（可空与嵌套诊断码，覆盖正文 §5.2 第 2、4 条）**：`handle T?`、`handle(own) T?`（含括号分组与别名展开）报 **`E0304`**（泛型实例化报 **`E0305`**），不再引用已退役的 `W0301`；`handle? T` 报 **`E0301`**；`handle(own)? T` 合法（复用 `idx = u32::MAX` 空位零膨胀）。
2. **`P20-R2`（`next/00 §1.7.1` 组合矩阵行，补全正文 §2.2）**：新增 `handle(own)` / `handle(own)?` 合并行，7 列与 `handle` 行一致（值类型 ✅、容器 ✅、视图 ❌ `E0203`、`dyn P` / `fn` / 另一引用构造器 / `T?` 均 ❌ `E0304`，实例化 `E0305`）。
3. **`P20-R3`（`handle(own)? T` 窄化、槽位腾空与消费解包，与 `heap? T` 同构）**：
   - `null`（`idx == u32::MAX`）在作用域出口析构、`drop o`、覆写旧值及 `.take()` 空槽上均为空操作；
   - 不支持 `?.` 方法调用；经 `if o != null` / `guard o != null else` 窄化为 `handle(own) T` 后可调用 `.weak()` / `.get()` / `.get_mut()` / `.is_borrowed()`，窄化区内受 `core/02 §4.3` 窄化锁约束（禁 `own o` / `mut o` / 重赋值，违者报 `E0202`）；
   - 可变槽位腾空直接复用 `next/10 §4` 既有泛型 `T?.take(mut self) -> T?`；剥离可空层得到 `handle(own) T` 走 `core/01 §6 #4` 与 `core/02 §4.3` 消费解包三通道（`is some(own h)`、`??`、`?`）。
4. **`P20-R4`（自动脱壳与 guard 成员投射）**：`handle(own) T` 与 `handle T` **不**自动脱壳，直接访问 `T` 的字段或方法报 **`E0339`**（提示 `h.get()?` / `h.get_mut()?`）；`borrow T` / `borrow(mut) T` 透明投射字段与 `self`（及具写权限 `borrow(mut) T` 的 `mut self`）方法，调用 `own self` 消费方法报 **`E0211`**。
5. **`P20-R5`（局部主柄的 guard 经块尾或 `return` 逃逸，补全正文 §3.1）**：同函数词法可判的局部主柄派生的 guard 经词法块尾表达式或 `return` 逃出该主柄作用域的，静态报 **`E0202`**；动态/间接持有路径仍走 §3.2 `Deferred`。
6. **`P20-R6`（禁止可空 guard）**：`borrow? T`、`borrow(mut)? T`（含括号分组与别名展开）一律报 **`E0304`**（泛型实例化报 **`E0305`**）；引用构造器外层 `?` 仅对 `heap`、`gc`、`arena('a)`、`handle(own)`、`raw` 合法。
7. **`P20-R7`（落地触点与谓词表更正，覆盖正文 §4、§8.2 第 3 条）**：去掉误指 `next/01 §4.3` 含 `handle` 行的表述，补齐 `core/00 §3.2`、`next/01 §4.1`、`next/02 §5.1`（`DomainBound` 与 `ThreadLocal` `E0713`）、`next/04 §6.2`（`!ArenaStorable` `E0711`）、`next/05 §5.3`（`handle(own) T` 非 `TreeOnly`）五处触点。**（勘误，用户 2026-11-16 裁定：`E0711` 是笔误，`ArenaStorable` 违例的登记码是 `E0327`，next/04 §6.2 已按 `E0327` 落地；见 [`S2.2-0` 验收报告](../../../../tests/2026-11-12_s2_2_0_acceptance.md) §4 第 1 项。）**
8. **B 类随案项（`P20-R8`～`R11`）**：`mut g: borrow T` 报 `E0106`；引用构造器作固有/trait `impl` 目标报 `E0516`；弱柄 `w != null` 仅作布尔判等、删 `next/05 §1.2`“可空窄化”措辞；`next/00 §1.7.1` 第 3 条别名展开同步检查 `E0301`、`E0304`、`E0331`。
9. **C 类转交项（`P20-R12`～`R14`，不阻塞 `S2.2-0`）**：分别由 `P-26 v2`、`T3` 包身份键 / `next/05 §2.1.1` 及 `S2.2-1` 失败关闭语料（含台账 `D75`）承接。
