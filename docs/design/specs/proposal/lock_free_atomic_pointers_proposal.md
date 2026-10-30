# 安全无锁（Lock-Free）指针原语提案：`AtomicShared<T>` 与 `AtomicHeap<T>`

> **状态**：草案（待用户评审拍板）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺、第 7 条 L0 推演）
> **关联规范**：[`next/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md) §5.1 / §6 / §7.1、[`core/00_memory_model.md`](../core/00_memory_model.md) §11（`A1`、`A14`、`A16`）、[`next/00_syntax_and_control_flow.md`](../next/00_syntax_and_control_flow.md) §1.7.1

---

## 1. 背景与问题定位

在现行 [`next/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md) §5.1 第 7″ 行与 [`next/00 §1.7.1`](../next/00_syntax_and_control_flow.md) 中，`Atomic<F>`（及 `shared(atomic) U`）的内层类型 `F` **仅限标量类型**（整数、`bool`）。

这一限制导致：
- **已支持**：基于定长数组、下标与序列号的无锁算法（如 SPSC/MPMC 有界环形队列、无锁位图、`{ idx: u32, gen: u32 }` 打包整数句柄池）可以用纯安全代码写出；
- **不支持**：基于**动态堆节点指针 CAS** 的核心无锁算法——包括 **RCU（Read-Copy-Update）无锁配置/路由热替换**、**Treiber 无锁栈**、**Michael-Scott 无锁队列**、**无锁单次移交信箱（Atomic Mailbox）**——在安全代码中无法表达。

而在 C / C++ / Rust 中，手写基于指针的无锁算法之所以极其困难且必须大量使用 `unsafe`，是因为直接对裸指针做 CAS 会遭遇两大经典内存安全绝症：
1. **并发“读取-释放”悬垂（Read-vs-Free UAF）**：线程 A 读取栈顶指针 `p = head.load()` 并准备读取 `p->next` 时，线程 B 先一步完成 `pop()` 并立即 `free(p)`，线程 A 随即解引用已释放内存；
2. **ABA 问题**：线程 A 读取 `p` 后被抢占，线程 B 将 `p` 弹出释放，又分配了一个新节点恰好落在同一地址 `p` 并推入栈顶；线程 A 恢复后执行 `CAS(&head, p, next)` 误判成功，将栈结构破坏。

本提案在不引入任何 `unsafe`（`mask [Unsafe]`）、不引入复杂生命周期或纪元（Epoch）标注的前提下，在 `std.thread.atomic` / `std.fiber.sync` 中增补两个正交的白盒无锁指针原语——**`AtomicShared<T>`** 与 **`AtomicHeap<T>`**，从公理层面同时根治并发 UAF 与 ABA 问题。

---

## 2. A/B/C 三角取舍分析（[`AGENTS.md §4` 第 1 条](../../../../AGENTS.md)）

- **A（编码心智负担最低）**：
  - 用户无需理解或管理 Hazard Pointer 槽位、Epoch `pin(&Guard)` 生命周期传染或裸指针；
  - 仅用符合直觉的 `load()`、`store()`、`swap()`、`compare_exchange()` 即可写出 100% 内存安全的 RCU 热替换、Treiber 无锁栈与无锁单次移交槽。
- **B（编译期与运行期形式化安全，遵循 L0 公理 `A1`、`A14`、`A16`）**：
  - **`AtomicHeap<T>`（独占指针原子槽，守恒公理 `A1`）**：只暴露线性所有权交换操作（`swap` / `take` / `store` / `try_put`），**严禁暴露 `load()` 共享读取**。任一时刻 `heap T` 对象要么在原子槽内，要么被唯一线程取走，静态杜绝并发读取与二次释放；
  - **`AtomicShared<T>`（共享指针原子槽，守恒公理 `A16`）**：`load()` 原语在返回前已完成原子保活（`strong_rc >= 1`），彻底消除 Read-vs-Free UAF；在 `compare_exchange(expected, desired)` 期间，因为调用方栈上持有着 `expected: shared? T` 的强引用，目标节点在 CAS 完成前**物理上不可能被释放并重用同一地址，100% 天然免疫 ABA 问题**！
- **C（实现期优化目标，遵循 R-D）**：
  - `AtomicHeap<T>` 物理上就是单个 8B 原子指针（空位优化 `0x0 == null`），`swap` / `take` / `try_put` 直接编译为单条硬件 `XCHG` / `CMPXCHG` 指令，零计数、零额外内存开销；
  - `AtomicShared<T>` 底层实现可采用差分引用计数（Differential RC / Split Reference Count，同 C++20 `std::atomic<std::shared_ptr<T>>` 或 Rust `ArcSwap`），无锁快路径吞吐为**目标值（待实测，阶段 4 S4.2 C99 后端回填）**。

---

## 3. 核心设计

### 3.1 原语一：`AtomicHeap<T>` —— 独占所有权无锁移交槽（守恒公理 `A1`）

#### 3.1.1 定位与类型约束
- **适用场景**：无锁单次投递信箱（Mailbox）、MPSC 单槽交换、一次性延迟初始化接管、无锁任务窃取槽；
- **类型要求**：内层 `T` 必须满足 **`Send(T)`**（因 `heap T` 经原子槽跨线程移交所有权，违反报 `E0704`）且不得为引用构造器类型（遵守 `next/00 §1.7.1` 组合矩阵 `E0304`/`E0305`）；
- **自身特征**：`UniqueMove(AtomicHeap<T>)`；当 `Send(T)` 时满足 `Send(AtomicHeap<T>) ∧ Sync(AtomicHeap<T>)`（通常置于 `shared` 结构体字段或全局 `static` 中供多线程并发访问）；
- **物理表示**：8B 原子指针（与 `heap? T` 同构，`0x0` 编码 `null`）。

#### 3.1.2 完备 API 表面与语义

> **核心安全铁律**：`AtomicHeap<T>` **不提供 `load()` 方法**！所有读取都必须同时将槽内指针移出（`take` / `swap`），保证全过程严格满足 `A1` 独占所有权守恒。

| 方法签名 | 语义与所有权流转 | 硬件指令映射 |
| :--- | :--- | :--- |
| `AtomicHeap.new(own init: heap? T = null) -> AtomicHeap<T>` | 创建初始装有 `init`（或空）的原子独占槽 | 普通初始化 |
| `s.take(self, order: MemoryOrder = MemoryOrder.Acquire) -> heap? T` | 原子地将槽置为 `null` 并返回原 `heap? T` 的唯一所有权（等价于 `s.swap(null, order)`） | 单条 `XCHG(ptr, 0)` |
| `s.swap(self, own next: heap? T, order: MemoryOrder = MemoryOrder.AcqRel) -> heap? T` | 原子地将 `next` 放入槽中，并返回原 `heap? T` 的唯一所有权 | 单条 `XCHG(ptr, next)` |
| `s.store(self, own next: heap? T, order: MemoryOrder = MemoryOrder.Release) -> void` | 原子地将 `next` 换入槽中；若换出的旧值非空，当场析构释放旧 `heap T` | `XCHG` + 条件 `drop` |
| `s.try_put(self, own item: heap T, order: MemoryOrder = MemoryOrder.AcqRel) -> heap? T` | **无损 CAS 填入**（同 `SlotBuf.put` C-56 纪律）：若当前槽为 `null`，原子写入 `item` 并返回 `null`；若当前槽非空，槽保持不变，**将未消费的 `item` 原样交还调用方**（绝不静默丢弃或释放 `item`） | 单条 `CMPXCHG(ptr, 0, item)` |
| `s.is_null(self, order: MemoryOrder = MemoryOrder.Acquire) -> bool` | 只读探测当前槽是否为空（不返回指针） | 原子读 `ptr == 0` |
| `drop s`（作用域出口） | 若槽内仍持有非空 `heap T`，析构 pointee 并释放堆壳 | 常规析构 |

---

### 3.2 原语二：`AtomicShared<T>` —— 共享所有权无锁读写与 CAS 槽（守恒公理 `A16`）

#### 3.2.1 定位与类型约束
- **适用场景**：
  1. **RCU（Read-Copy-Update）无锁读多写少热更新**：全局配置、路由表、快照字典的无锁读取与后台原子切换；
  2. **动态节点无锁数据结构**：Treiber 无锁栈、Michael-Scott 无锁队列、无锁链表与跳表。
- **类型要求**：内层 `T` 必须满足 `shared T` 的载荷约束（即 **`Send(T) ∧ Sync(T)`**，[`next/02 §5.1`](../next/02_concurrency_and_fiber.md) 第 7 行；若用于 `AtomicSharedMutex<T>` 则需 `Send(T)`）且不得为引用构造器类型；
- **自身特征**：`UniqueMove(AtomicShared<T>)`；当 `Send(T) ∧ Sync(T)` 时满足 `Send(AtomicShared<T>) ∧ Sync(AtomicShared<T>)`。

#### 3.2.2 完备 API 表面与语义

| 方法签名 | 语义与引用计数守恒（`A16`） |
| :--- | :--- |
| `AtomicShared.new(own init: shared? T = null) -> AtomicShared<T>` | 创建初始持有 `init` 的原子共享槽（`own` 零计数移入槽中） |
| `s.load(self, order: MemoryOrder = MemoryOrder.Acquire) -> shared? T` | **无锁安全加载**：原子读取当前槽指向的对象并递增一份强引用计数（`strong_rc++`）后返回。**线性化保证**：只要 `load()` 观察到某对象指针，该对象的 `strong_rc` 在 `load()` 完成前绝不会归零析构（底层由差分引用计数 / Hazard 保护承接） |
| `s.store(self, own next: shared? T, order: MemoryOrder = MemoryOrder.Release) -> void` | 原子地将 `next`（零计数移入）写入槽中，并对被替换出的旧对象（若非空）释放一份强引用（`strong_rc--`，归零即析构） |
| `s.swap(self, own next: shared? T, order: MemoryOrder = MemoryOrder.AcqRel) -> shared? T` | 原子地将 `next` 移入槽中，并将旧 `shared? T` 原样交还调用方（净引用计数变化为 0） |
| `s.compare_exchange(self, expected: shared? T, own desired: shared? T, order: MemoryOrder = MemoryOrder.AcqRel) -> bool` | **按对象身份（指针地址）原子 CAS**：<br>• 若当前槽内指针与 `expected` 指向同一对象（或同为 `null`），原子替换为 `desired`（`own` 移入槽中），对槽原有的那份引用执行 `strong_rc--`，返回 `true`；<br>• 若不相等，槽保持不变，释放传入的 `desired`（`strong_rc--`），返回 `false`。 |
| `drop s`（作用域出口） | 若槽内持有非空 `shared T`，对其执行 `strong_rc--`（归零即析构） |

---

### 3.3 L0 安全性与 ABA 免疫推演证明

#### 3.3.1 为什么 `AtomicShared<T>` 天然 100% 免疫并发 UAF 与 ABA？

以经典的 **Treiber 无锁栈（Lock-Free Treiber Stack）** 为例，在 Jenny 中使用 `AtomicShared<Node<T>>` 编写，**无需一行 `mask [Unsafe]`**：

```jenny
import std.thread.atomic.{AtomicShared, MemoryOrder}

pub struct Node<T: Send + Sync> {
    pub value: T,
    pub next: shared? Node<T>,   // 注意：val 不可变字段！构造后永不改写，时间戳严格递减，100% 无环！
}

pub struct LockFreeStack<T: Send + Sync> {
    head: AtomicShared<Node<T>>,
}

impl<T: Send + Sync> LockFreeStack<T> {
    pub fn new() -> LockFreeStack<T> {
        return LockFreeStack<T> { head: AtomicShared.new(null) }
    }

    pub fn push(self, item: T) -> void {
        while true {
            val cur: shared? Node<T> = self.head.load(MemoryOrder.Relaxed)
            val new_node: shared Node<T> = new shared Node<T> { value: item, next: cur }
            if self.head.compare_exchange(cur, own new_node, MemoryOrder.Release) {
                return
            }
        }
    }

    pub fn pop(self) -> T? {
        while true {
            val cur: shared? Node<T> = self.head.load(MemoryOrder.Acquire)
            guard cur is some(head_node) else {
                return null
            }
            val next_node: shared? Node<T> = head_node.next
            if self.head.compare_exchange(head_node, own next_node, MemoryOrder.AcqRel) {
                return head_node.value
            }
        }
    }
}
```

**逐点推演验证**：
1. **无 Read-vs-Free UAF（$\Omega_1 / \Omega_3$）**：
   - 在 `pop()` 中，线程 A 执行 `val cur = self.head.load()` 并窄化出 `head_node: shared Node<T>`；
   - 此时线程 A 的栈帧局部绑定 `cur` 持有一份实打实的 `strong_rc >= 1`；
   - 即便线程 B 在此刻抢占并成功弹出 `head_node`，`head_node` 的 `strong_rc` 只会从 `2` 减为 `1`（不会归零释放）；因此线程 A 随后读取 `head_node.next` **100% 安全，绝无 UAF**！
2. **无 ABA 问题**：
   - 传统无锁栈之所以发生 ABA，是因为节点 `A` 被线程 B 弹出后**立即释放回了分配器**，随后新分配的节点又复用了同一内存地址 `A`；
   - 在上面的 Jenny 代码中，只要线程 A 正处于 `load()` 与 `compare_exchange(head_node, ...)` 之间，线程 A 局部变量 `head_node` 就一直持有该节点的强引用（`strong_rc >= 1`），**该节点的内存块在线程 A 完成本次 CAS 尝试前绝对不会被归还给内存分配器**，新分配的节点物理上不可能复用 `head_node` 的地址，ABA 路径被 100% 物理阻断！
3. **无引用计数环泄漏（100% 确定性释放）**：
   - `Node<T>` 的 `next` 字段是 **`val`（不可变）字段**；
   - 由构造事务公理，$t(\text{new\_node}) > t(\text{cur})$ 严格单调递增，链表内部绝对不可能形成环；每个被弹出的节点在所有局部观察者离开作用域后立即确定性释放！

#### 3.3.2 典型场景二：RCU 无锁配置热替换（零读锁开销）

```jenny
pub struct RouterTable {
    pub version: i64,
    pub default_upstream: String,
}

pub struct Gateway {
    table: AtomicShared<RouterTable>,
}

impl Gateway {
    // 热路径：成千上万个工作纤程并发调用，全程 0 互斥锁阻塞
    pub fn route(self) -> String {
        if self.table.load(MemoryOrder.Acquire) is some(t) {
            return t.default_upstream
        }
        return "127.0.0.1"
    }

    // 控制面：后台线程构建好新表后一键原子切换，旧表在正在读它的请求结束后自动释放
    pub fn reload(self, own new_table: shared RouterTable) -> void {
        self.table.store(own new_table, MemoryOrder.Release)
    }
}
```

---

## 4. 受影响的规范与编译器文件清单

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **vNext 并发与纤程规范** | [`docs/design/specs/next/02_concurrency_and_fiber.md`](../next/02_concurrency_and_fiber.md) | • §5.1 判定表第 16 行：在 `Atomic<F>` 旁并列登记 `AtomicHeap<T>`（$\text{Send} \land \text{Sync} \iff \text{Send}(T)$）与 `AtomicShared<T>`（$\text{Send} \land \text{Sync} \iff \text{Send}(T) \land \text{Sync}(T)$）；<br>• §7.1 `std.fiber.sync` / `std.thread.atomic`：补充 `AtomicHeap<T>` 与 `AtomicShared<T>` 的方法表面与线性化契约 |
| **vNext 谓词封闭表** | [`docs/design/specs/next/01_traits_and_generics.md`](../next/01_traits_and_generics.md) | §4.3 六大类型谓词表补入 `AtomicHeap<T>` / `AtomicShared<T>` 行（`NeedsDrop = true`，`IsView = false`，`DomainBound = false`，`MayContainStrongGc = false`） |
| **全量实现规划** | [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) | 阶段 3 S3.3（同步原语实现）纳入 `AtomicHeap<T>` 与 `AtomicShared<T>` 的检查器与 `jrt` 建模 |

---

## 5. 待用户拍板的决策点

1. **决策点 Q1（命名与形态）**：
   - 采用独立具名泛型类型 **`AtomicHeap<T>`** 与 **`AtomicShared<T>`**（位于 `std.thread.atomic` / `std.fiber.sync`），既遵守 [`next/00 §1.7.1`](../next/00_syntax_and_control_flow.md)“引用构造器不直接嵌套”的结构规则，又把独占语义（只许 `swap`/`take`/`try_put`）与共享语义（支持 `load`/`compare_exchange`）在类型名上清晰分开——是否同意？
2. **决策点 Q2（`AtomicHeap<T>` 严禁 `load` 的安全边界）**：
   - 确认 `AtomicHeap<T>` 仅提供转移所有权的 `take` / `swap` / `store` / `try_put` 与布尔探测 `is_null`，不暴露 `load()`，以确保 8B 零开销且 100% 满足 `A1` 独占守恒——是否同意？
3. **决策点 Q3（`AtomicShared<T>` 的 CAS 失败返回值）**：
   - §3.2.2 中 `compare_exchange` 返回 `bool`；是否需要额外提供 `compare_exchange_val`（失败时返回当前槽内的最新 `shared? T`，省去下一轮循环开头再调一次 `load()`）？

---

## 6. 独立评审意见（2026-10-30）

> 本节为评审记录，不是拍板结论。

### 6.1 结论

**建议拆分评审。`AtomicHeap` 方向基本合理；`AtomicShared` 的证明和示例尚不能支持拍板。**

### 6.2 `AtomicHeap<T>`

不提供 `load()`、只允许所有权交换，确实能避免共享读取导致的 UAF，API 边界清晰，但需补两项：

1. 提案称可放入全局 `static`，现行 [next/02](../next/02_concurrency_and_fiber.md) §5.2 却只允许编译期常量或 `shared(mode) T`。若允许原子槽作为永不析构的全局静态对象，必须显式扩展该规则。
2. CAS 需要区分成功 / 失败内存序；单个 `AcqRel` 或 `Release` 参数不能直接映射到所有硬件原子 API 的失败路径。

### 6.3 `AtomicShared<T>`

1. **安全 `load()` 的实现协议尚未给出**。“读取指针并增加 `strong_rc`”本身不能消除 Read-vs-Free；提案也承认需要差分计数或 Hazard 保护，但没有定义指针读取、保护发布、二次验证的次序，槽内差分计数的守恒与溢出，退出保护区后的释放规则，以及所选实现是否真正 lock-free。因此，“100% 无锁安全加载”目前仍是待证明目标。
2. **Treiber `push` 失败重试不成立**。`compare_exchange` 失败会消费并释放 `desired`，但 `push` 每轮都执行 `own new_node`。第一次 CAS 失败后，`new_node` 已被消费，下一轮不能继续使用。需要保留原引用、每轮构造副本，或让失败结果同时归还 `desired`；Q3 只增加“返回当前槽值”不能解决这个问题。
3. **泛型 `pop()` 返回元素不成立**。`return head_node.value` 对一般 `T: Send + Sync` 既不保证可复制，也不能从共享宿主移出独占字段。应限制元素类型、返回节点共享引用，或要求显式克隆。
4. **ABA 结论过宽**。持有 `expected` 强引用能阻止该对象地址被释放复用，可以阻止经典地址 ABA；但不能阻止同一个存活节点被移除后重新插入的**逻辑 ABA**。结论应限定为“防止因地址复用产生的 ABA”。

### 6.4 决策建议

- **Q1、Q2**：命名及 `AtomicHeap` 禁止 `load` 可接受，先补静态对象和内存序规则。
- **Q3**：需重新设计失败结果，至少同时考虑当前值与未消费的 `desired`。
- `AtomicShared` 应先完成一份具体算法定稿及 Treiber 全路径推演，再决定是否拍板。
