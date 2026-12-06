# 安全无锁（Lock-Free）指针原语提案：`AtomicHeap<T>` 与 `AtomicShared<T>`

> **状态**：草案 v2（2026-10-30 根据首轮独立评审意见重构：拆分为 Part A `AtomicHeap<T>` 与 Part B `AtomicShared<T>` 独立评审；补齐全局 `static` 规则、CAS 成功/失败双内存序、Split-RC 差分引用计数完整协议、修正 Treiber 栈推演与 ABA 边界）
> **提出日期**：2026-10-30
> **遵循宪章**：[`AGENTS.md`](../../../../AGENTS.md) §3.3（改语言的流程）、§4（v2.0 教训，尤其第 1 条先取舍再设计、R-A 隐式化不转嫁代价、R-B 不做全路径微优化、R-D 不做过度承诺、第 7 条 L0 推演）
> **关联规范**：[`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §5.1 / §5.2 / §6 / §7.1、[`core/00_memory_model.md`](../reference/06_memory_model_and_axioms.md) §11（`A1`、`A14`、`A16`）、[`core/05_storage_classes.md`](../reference/07_storage_classes.md) §4 / §5 / §9、[`next/00_syntax_and_control_flow.md`](../reference/02_type_system.md) §1.7.1

---

## 1. 背景与拆分评审结构

在现行 [`next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) §5.1 第 7″ 行与 [`next/00 §1.7.1`](../reference/02_type_system.md) 中，`Atomic<F>`（及 `shared(atomic) U`）的内层类型 `F` **仅限标量类型**（整数、`bool`）。这使动态堆节点指针的无锁交换与 CAS（单次移交信箱、RCU 无锁配置热替换、Treiber 无锁栈等）在安全代码中无法表达。

根据首轮独立评审建议（见文末 §7），本提案 v2 将两类复杂度与证明义务截然不同的原语**拆分为两个独立部分（可分别拍板落地）**：
- **Part A：`AtomicHeap<T>`（独占所有权无锁移交槽，守恒公理 `A1`）** —— 8B 零额外开销，严禁 `load()` 共享读取，仅支持线性所有权交换（`take` / `swap` / `store` / `try_put`）；
- **Part B：`AtomicShared<T>`（共享所有权无锁读写与 CAS 槽，守恒公理 `A16`）** —— 基于 16B **差分引用计数（Split Reference Counting）** 完整协议实现无锁 `load()` 与 `compare_exchange()`。

---

## 2. 公共基础规则补齐（回应评审 §7.2 第 1、2 条）

### 2.1 全局 `static` 承载原子类型的显式扩展（[`next/02 §5.2`](../candidate/01_concurrency_and_fiber.md)、[`core/05 §9`](../reference/07_storage_classes.md)）

现行 [`next/02 §5.2`](../candidate/01_concurrency_and_fiber.md) 与 [`core/05 §9`](../reference/07_storage_classes.md) 第 11 行规定全局 `static` 仅允许“编译期常量或 `shared(mode) T`”。为允许无锁状态槽直接作为进程级全局静态对象（无需再套一层 `shared` 堆分配壳），显式扩展该规则：
1. **准入类型扩展**：全局 `static` 允许存放 `Atomic<F>`、`AtomicHeap<T>`（要求 `Send(T)`）与 `AtomicShared<T>`（要求 `Send(T) ∧ Sync(T)`），其初始值表达式必须为编译期可求值的空槽或常量初始化器（如 `AtomicHeap.new(null)`、`AtomicShared.new(null)`、`Atomic.new(0)`）；
2. **绑定只读与生命周期（对齐 `core/05 §9` `CARD-8` / `CARD-9`）**：
   - 全局 `static` 绑定本身只读，不可重赋值、不可对其取 `mut` 借用（`E0106`），原子槽的所有操作方法均以只读 `self` 接收者调用；
   - 全局 `static` 的生命期为整个进程，进程正常退出时**不运行全局 `static` 的析构函数**（[`core/05 §9` 第 5 行 `CARD-8`](../reference/07_storage_classes.md)）。若需在退出前显式清理槽内对象，由用户代码调用 `SLOT.take()` 或 `SLOT.store(null)`。

### 2.2 CAS 操作的成功 / 失败双内存序规则（`success_order` / `fail_order`）

在 C11 / LLVM 与硬件原子指令集中，比较并交换（CAS）在成功（读-改-写）与失败（纯加载）路径上的内存序约束不同：失败路径不执行写操作，故 **`fail_order` 不得为 `Release` 或 `AcqRel`**。

因此，本提案中所有 CAS 原语统一采用双内存序参数（带合理默认值）：
- `success_order: MemoryOrder = MemoryOrder.AcqRel`
- `fail_order: MemoryOrder = MemoryOrder.Acquire`
- **合法性约束**：若传入 `fail_order == MemoryOrder.Release` 或 `MemoryOrder.AcqRel`，按 `MemoryOrder.Acquire`（当 `success_order` 为 `Acquire`/`AcqRel`）或 `MemoryOrder.SeqCst`（当 `success_order` 为 `SeqCst`）归一处理（或在编译期常量折叠时报错）。

---

## 3. Part A：`AtomicHeap<T>` —— 独占所有权无锁移交槽（守恒公理 `A1`）

### 3.1 定位、表示与类型约束
- **适用场景**：无锁单次投递信箱（Mailbox）、MPSC 单槽交换、一次性接管槽、工作窃取单槽；
- **类型要求**：内层 `T` 必须满足 **`Send(T)`**（因 `heap T` 经原子槽跨线程移交所有权，违反报 `E0704`）且不得为引用构造器类型（遵守 [`next/00 §1.7.1`](../reference/02_type_system.md) 组合矩阵 `E0304`/`E0305`）；
- **自身特征**：`UniqueMove(AtomicHeap<T>)`；当 `Send(T)` 时满足 `Send(AtomicHeap<T>) ∧ Sync(AtomicHeap<T>)`；
- **物理表示**：8B 原子指针（与 `heap? T` 同构，`0x0` 编码 `null`，零额外元数据）。

### 3.2 完备 API 表面与语义（Part A）

> **核心安全公理**：`AtomicHeap<T>` **严禁提供 `load()` 方法**！所有读取操作都必须原子地将槽内指针移出（`take` / `swap`），保证任一时刻 `heap T` 对象要么唯一驻留在原子槽内，要么被唯一线程移出持有，100% 满足 `A1` 独占所有权守恒，零 UAF 风险。

| 方法签名 | 语义与所有权流转 | 底层原子操作 |
| :--- | :--- | :--- |
| `AtomicHeap.new(own init: heap? T = null) -> AtomicHeap<T>` | 创建初始装有 `init`（或空）的原子独占槽 | 初始化 |
| `s.take(self, order: MemoryOrder = MemoryOrder.Acquire) -> heap? T` | 原子地将槽置为 `null` 并返回原 `heap? T` 的唯一所有权（等价于 `s.swap(null, order)`） | `atomic_exchange(ptr, 0, order)` |
| `s.swap(self, own next: heap? T, order: MemoryOrder = MemoryOrder.AcqRel) -> heap? T` | 原子地将 `next` 放入槽中，并返回原 `heap? T` 的唯一所有权 | `atomic_exchange(ptr, next, order)` |
| `s.store(self, own next: heap? T, order: MemoryOrder = MemoryOrder.Release) -> void` | 原子地将 `next` 换入槽中；若换出的旧值非空，当场析构释放旧 `heap T` | `atomic_exchange` + 条件 `drop` |
| `s.try_put(self, own item: heap T, success_order: MemoryOrder = MemoryOrder.AcqRel, fail_order: MemoryOrder = MemoryOrder.Acquire) -> heap? T` | **无损 CAS 填入**（同 `SlotBuf.put` C-56 纪律）：若当前槽为 `null`，以 `success_order` 原子写入 `item` 并返回 `null`；若当前槽非空，以 `fail_order` 保持槽不变，**将未消费的 `item` 原样交还调用方** | `atomic_compare_exchange_strong(ptr, 0, item, success_order, fail_order)` |
| `s.is_null(self, order: MemoryOrder = MemoryOrder.Acquire) -> bool` | 只读探测当前槽是否为空（不返回指针） | `atomic_load(ptr, order) == 0` |
| `drop s`（局部或宿主析构） | 若槽内仍持有非空 `heap T`，析构 pointee 并释放堆壳 | 常规析构 |

---

## 4. Part B：`AtomicShared<T>` —— 共享所有权无锁读写与 CAS 槽（守恒公理 `A16`）

### 4.1 为什么普通 `shared T` 不能直接做无锁 `load()`？（回应评审 §7.3 第 1 条）

普通 `shared T`（[`core/05 §5`](../reference/07_storage_classes.md)）的强引用计数 `global_rc` 存放在堆控制块 `SharedCtrl<T>` 内。若槽内只存 8B 指针 `ptr`：
- 当读者线程 A 执行第 1 步 `p = atomic_load(&slot)` 后、第 2 步 `atomic_fetch_add(&p->global_rc, 1)` 前；
- 写者线程 B 执行 `slot.store(null)` 将 `p->global_rc` 减至 `0` 并释放 `p`；
- 线程 A 随即在第 2 步对已释放内存执行 `fetch_add`，触发 **Read-vs-Free UAF**！

因此，要实现真正无锁（Lock-Free）且无需全局 Hazard Pointer / Epoch 回收器守护的 `AtomicShared<T>`，必须在规范中完整定义 **差分引用计数（Split Reference Counting / Differential RC）协议**。

### 4.2 Split-RC（差分引用计数）L0 形式化协议与 `A16` 守恒证明

#### 4.2.1 物理表示（16B 对齐双字原子槽）

1. **堆控制块 `SharedCtrl<T>`**：
   - 包含有符号 64 位原子全局计数 **`global_rc: Atomic<i64>`**（及数据载荷 `T`）。
   - 普通 `shared T` 变量创建时 `global_rc = 1`；普通复制 `shared T` 执行 `fetch_add(&ctrl->global_rc, +1, Relaxed)`；普通销毁 `shared T` 执行 `fetch_sub(&ctrl->global_rc, 1, AcqRel)`（若减后结果等于 `0`，析构 `T` 并释放控制块）。
2. **`AtomicShared<T>` 16B 原子槽描述符（16 字节对齐，`alignas(16)`）**：
   ```c
   typedef struct alignas(16) JnAtomicSharedSlot {
       JnSharedCtrl* ptr;        /* 低 64 位：指向 SharedCtrl<T> 的指针（NULL = 空） */
       uint64_t      local_rc;   /* 高 64 位：经本槽直接借出、尚未合并入 global_rc 的读者计数 */
   } JnAtomicSharedSlot;         /* 16B，由 128-bit 原子指令 CMPXCHG16B / CASP / LDXP+STXP 操作 */
   ```

#### 4.2.2 `A16` 差分强引用守恒不变式

设对象 $O$ 当前被 $M$ 个普通 `shared T` 绑定直接持有，且同时驻留在若干个 `AtomicShared<T>` 槽 $S_1, \dots, S_k$ 中（每个槽 $S_j$ 当前的高 64 位计数为 $\text{local\_rc}(S_j)$）。
**差分守恒定律（Invariant Split-A16）**：
1. 每当一个非空对象 $O$ 被放入某个 `AtomicShared<T>` 槽 $S_j$ 时，槽 $S_j$ 持有一份来自 `global_rc` 的**基础槽位份额（`+1`）**，且初始 $\text{local\_rc}(S_j) = 0$；
2. 每当读者经 `S_j.load()` 成功获取一份新的 `shared T` 时，读者**不在 `load()` 中递增 `O->global_rc`**，而是通过 16B CAS 原子地将槽内的 $\text{local\_rc}(S_j)$ **加 1**；而该读者拿到的 `shared T` 在未来销毁时，会正常将 `O->global_rc` **减 1**；
3. 每当槽 $S_j$ 中的旧值 `{ old_ptr: O, local_rc: L }` 被 `store` / `swap` / `compare_exchange` 替换出槽（或槽自身析构）时，替换线程一次性将这 $L$ 份赊账补回 `O->global_rc`，同时扣除槽自身的基础份额 `-1`，即对 `O->global_rc` 原子执行：
   $$\texttt{atomic\_fetch\_add}(\&O\to\texttt{global\_rc},\; \text{i64}(L) - 1,\; \texttt{AcqRel})$$
4. **守恒恒等式**：在任意线性化时刻，对象 $O$ 的真实存活强引用总数 $N_{\text{true}}(O)$ 恒等于：
   $$N_{\text{true}}(O) \equiv \texttt{global\_rc}(O) + \sum_{S_j.\text{ptr} == O} \texttt{local\_rc}(S_j) > 0$$
   且因为对任意驻留槽 $\text{local\_rc}(S_j) \ge 0$，只要 $O$ 仍驻留在至少一个原子槽中，哪怕所有外部读者都已先把自己的 `shared T` 销毁（使 `global_rc` 暂时小于等于 `0`，甚至为负值，但必有 $\texttt{global\_rc}(O) + \sum \texttt{local\_rc}(S_j) \ge 1$），`global_rc` 也**绝对不可能在槽被替换结算之前恰好归零**！只有当所有槽都完成 `fetch_add(L - 1)` 结算且所有外部 `shared T` 都已 `fetch_sub(1)` 后，`global_rc` 才会到达 `0` 并触发析构！

#### 4.2.3 五大原语的精确无锁状态机与溢出防线

1. **`load(self, order)`（无锁安全加载，100% 消除 Read-vs-Free UAF）**：
   - 循环执行 16B CAS 读取槽当前值 `cur = { ptr, local_rc }`：
     - 若 `cur.ptr == NULL`，返回 `null`；
     - **溢出冲刷防线（Flush Threshold）**：若 `cur.local_rc >= 0x7FFFFFFF_FFFFFFFFULL`（达到上限一半），先对 `cur.ptr->global_rc` 预加 `cur.local_rc`（若将越过 `i64::MAX` 则撤回并报可恢复故障 `REFCOUNT_OVERFLOW`），再用 16B CAS 将槽更新为 `{ cur.ptr, 0 }`；
     - 正常路径：用 16B CAS 将槽从 `{ cur.ptr, cur.local_rc }` 原子更新为 **`{ cur.ptr, cur.local_rc + 1 }`**（内存序 `Acquire`）；
     - 一旦 16B CAS 成功，`cur.ptr` 即作为一份合法的 `shared T` 返回给调用方（全程无需在 `load()` 中触碰堆块 `cur.ptr->global_rc`，**读路径对堆控制块零缓存行争用**！）。
2. **`swap(self, own next: shared? T, order)`**：
   - 将 `next`（已持有一份 `global_rc` 份额）封装为新槽值 `new_slot = { next_ptr, 0 }`；
   - 用 16B `atomic_exchange`（或 16B CAS 循环）将槽原子替换为 `new_slot`，取得旧槽值 `old_slot = { old_ptr, L }`；
   - 若 `old_ptr != NULL`：
     - 因为 `swap` 要把 `old_ptr` 作为一份独立的 `shared T` 返回给调用方（正好接管槽原本持有的那 `1` 份基础份额！），只需把槽内赊出的 $L$ 份计数补进 `old_ptr->global_rc`：
       `if (L > 0) atomic_fetch_add(&old_ptr->global_rc, (int64_t)L, Release);`
     - 返回 `old_ptr`。
3. **`store(self, own next: shared? T, order)`**：
   - 等价于调用 `val old = self.swap(own next, order)` 后立即销毁 `old`（即对 `old_ptr->global_rc` 一次性执行 `atomic_fetch_add(&old_ptr->global_rc, (int64_t)L - 1, AcqRel)`，若结果变为 `0` 则析构释放 `old_ptr`）。
4. **`compare_exchange(self, expected: shared? T, desired: shared? T, success_order, fail_order) -> shared? T`（回应评审 §7.3 第 2 条与 §7.4 Q3）**：
   - **签名改进**：
     1. `desired: shared? T` 以**默认只读模式**传入（而非 `own` 消费模式），仅在 CAS 成功进入槽时才为槽增加一份强引用（`desired` 在调用方手中始终保持有效，CAS 失败时调用方完全不丢失 `desired`）；
     2. 返回值定义为 **`CasSharedOutcome<T>`**（或提供布尔版 `compare_exchange` + 详情版 `compare_exchange_current`）：
   - **执行步骤**：
     - 读取槽当前快照 `cur = { cur_ptr, L }`；
     - 若 `cur_ptr != expected_ptr`：CAS 失败，返回 `false`（不修改槽，`desired` 未被消费）；
     - 若 `cur_ptr == expected_ptr`：
       - 若 `desired_ptr != NULL`，先对其递增一份基础槽位计数 `atomic_fetch_add(&desired_ptr->global_rc, +1, Relaxed)`；
       - 执行 16B CAS 尝试将 `{ expected_ptr, L }` 替换为 `{ desired_ptr, 0 }`（内存序 `success_order` / `fail_order`）；
       - 若 16B CAS 因并发读者修改了 `L`（但 `cur_ptr` 仍等于 `expected_ptr`）而未命中：自动在内部用最新 `L` 重试 16B CAS（对调用方透明，避免虚假失败！）；
       - 若 16B CAS 因 `cur_ptr` 已变为其他指针而失败：回滚刚才对 `desired_ptr` 的 `+1`，返回 `false`；
       - 若 16B CAS 成功：对换出的 `expected_ptr`（若非空）结算差分计数 `atomic_fetch_add(&expected_ptr->global_rc, (int64_t)L - 1, AcqRel)`（归零则析构），返回 `true`。

---

### 4.3 修正后的 Treiber 无锁栈完整推演（回应评审 §7.3 第 2、3、4 条）

针对首轮评审指出的三个关键问题：
1. **重试消费问题**：`compare_exchange` 改为接收只读 `desired: shared? T`（内部成功才 `retain`），且每轮根据最新 `cur` 构造节点；
2. **泛型元素提取问题（`E0208`）**：由于 `shared Node<T>` 是共享宿主，不能从中单独 `own` 移出 `UniqueMove` 字段。因此在无锁栈中，元素类型约束明确为 **`T: TrivialCopy + Send + Sync`**（或承载共享句柄 `shared U` / `String`；若需传递独占 `heap U`，则节点内嵌 `AtomicHeap<U>` 用 `.take()` 取出！）；
3. **ABA 边界精确表述**：在 `pop()` 中，线程 A 局部变量 `head_node` 持有强引用，保証 `head_node` 在 CAS 完成前**物理内存绝不会被释放并重分配给新创建的节点**，从而 **100% 物理阻断“因内存释放与地址重用产生的经典地址 ABA”**；同时因为 `Node` 每次 `push` 均通过 `new shared Node` 新建、弹出的旧节点绝不二次重新入栈，因此也**不存在“同一存活节点被弹出后再次插入”的逻辑 ABA**！

```jenny
import std.thread.atomic.{AtomicShared, AtomicHeap, MemoryOrder}

// -------------------------------------------------------------------------
// 形态 1：元素为可复制值或共享值（如 i64 / String / shared Config）
// -------------------------------------------------------------------------
pub struct Node<T: TrivialCopy + Send + Sync> {
    pub value: T,
    pub next: shared? Node<T>, // shared 对象内部无可变字段，构造后 next 永不改写，100% 无环
}

pub struct LockFreeStack<T: TrivialCopy + Send + Sync> {
    head: AtomicShared<Node<T>>,
}

impl<T: TrivialCopy + Send + Sync> LockFreeStack<T> {
    pub fn new() -> LockFreeStack<T> {
        return LockFreeStack<T> { head: AtomicShared.new(null) }
    }

    pub fn push(self, item: T) -> void {
        while true {
            val cur: shared? Node<T> = self.head.load(MemoryOrder.Relaxed)
            // item 满足 TrivialCopy，每轮重试均可安全复制构造指向最新 cur 的新节点
            val new_node: shared Node<T> = new shared Node<T> { value: item, next: cur }
            if self.head.compare_exchange(cur, new_node, MemoryOrder.Release, MemoryOrder.Relaxed) {
                return
            }
        } // 若 CAS 失败，new_node 在本轮末尾正常析构释放，下一轮基于最新 head 重试
    }

    pub fn pop(self) -> T? {
        while true {
            val cur: shared? Node<T> = self.head.load(MemoryOrder.Acquire)
            guard cur is some(head_node) else {
                return null
            }
            val next_node: shared? Node<T> = head_node.next
            if self.head.compare_exchange(head_node, next_node, MemoryOrder.AcqRel, MemoryOrder.Acquire) {
                // head_node.value 满足 TrivialCopy，合法复制返回，不触发 E0208
                return head_node.value
            }
        }
    }
}

// -------------------------------------------------------------------------
// 形态 2：传递任意独占对象 heap T（结合 AtomicShared + AtomicHeap！）
// -------------------------------------------------------------------------
pub struct UniqueNode<T: Send> {
    pub slot: AtomicHeap<T>,
    pub next: shared? UniqueNode<T>,
}
// push 时只分配一次 UniqueNode，CAS 失败仅更新新壳或由 slot.take() 无损交接；
// pop 成功时调用 return head_node.slot.take() 合法移出 heap? T！
```

---

## 5. 受影响的规范与编译器文件清单

| 类别 | 文件 | 修改内容 |
| :--- | :--- | :--- |
| **L0 存储类别卡片** | [`docs/design/specs/core/05_storage_classes.md`](../reference/07_storage_classes.md) | • §5（原生引用计数堆卡片）：补充当 `shared T` 与 `AtomicShared<T>` 交互时的 Split-RC 差分守恒公式；<br>• §9（静态区卡片）第 11 行：全局 `static` 准入类型补入 `Atomic<F>`、`AtomicHeap<T>`、`AtomicShared<T>` |
| **vNext 并发与纤程规范** | [`docs/design/specs/next/02_concurrency_and_fiber.md`](../candidate/01_concurrency_and_fiber.md) | • §5.1 判定表第 16 行：登记 `AtomicHeap<T>`（$\text{Send} \land \text{Sync} \iff \text{Send}(T)$）与 `AtomicShared<T>`（$\text{Send} \land \text{Sync} \iff \text{Send}(T) \land \text{Sync}(T)$）；<br>• §5.2：全局 `static` 允许原子槽类型；<br>• §7.1：补充 `AtomicHeap<T>` 与 `AtomicShared<T>` 的双内存序 API 与 Split-RC 线性化契约 |
| **vNext 谓词封闭表** | [`docs/design/specs/next/01_traits_and_generics.md`](../reference/03_traits_and_generics.md) | §4.3 六大类型谓词表补入 `AtomicHeap<T>` / `AtomicShared<T>` 行（`NeedsDrop = true`，`IsView = false`，`DomainBound = false`，`MayContainStrongGc = false`） |
| **全量实现规划** | [`docs/plan/next_full_implementation_plan.md`](../../../plan/next_full_implementation_plan.md) | 阶段 3 S3.3（同步原语实现）纳入 `AtomicHeap<T>` 与 `AtomicShared<T>` |

---

## 6. 待用户拍板的决策点（v2，支持拆分拍板）

1. **决策点 Q1（全局 `static` 准入扩展 + CAS 成功/失败双内存序）**：
   - 允许 `Atomic<F>` / `AtomicHeap<T>` / `AtomicShared<T>` 放入全局 `static`（遵循 `CARD-8` 进程退出不析构），并将 CAS 统一为 `(success_order, fail_order)` 双内存序签名——是否同意？
2. **决策点 Q2（Part A：`AtomicHeap<T>` 独立拍板）**：
   - `AtomicHeap<T>` 以 8B 原子指针实现，严禁 `load()`，仅提供 `take` / `swap` / `store` / `try_put` / `is_null`，100% 满足 `A1` 独占所有权守恒——是否同意先行拍板 Part A？
3. **决策点 Q3（Part B：`AtomicShared<T>` 的 16B Split-RC 差分计数协议与只读 `desired` CAS 签名）**：
   - 采用 §4.2 的 16B `{ ptr, local_rc }` 差分引用计数协议（消除 `load()` Read-vs-Free UAF 且读路径零堆块争用），且 `compare_exchange(expected, desired, success_order, fail_order)` 的 `desired` 采用只读传参（仅成功时为槽 `retain`，失败不丢失 `desired`）——是否同意拍板 Part B？

---

## 7. 历史独立评审记录（首轮，针对 v1 初稿，2026-10-30）

> 本节保留首轮对 v1 初稿的评审记录以备溯源；其中指出的问题均已在 v2（§1–§6）中逐条补齐与修正。

### 7.1 结论（针对 v1）

**建议拆分评审。`AtomicHeap` 方向基本合理；`AtomicShared` 的证明和示例尚不能支持拍板。**

### 7.2 `AtomicHeap<T>`（已在 v2 §2.1、§2.2、§3 补齐）

不提供 `load()`、只允许所有权交换，确实能避免共享读取导致的 UAF，API 边界清晰，但需补两项：

1. 提案称可放入全局 `static`，现行 [next/02](../candidate/01_concurrency_and_fiber.md) §5.2 却只允许编译期常量或 `shared(mode) T`。若允许原子槽作为永不析构的全局静态对象，必须显式扩展该规则。
2. CAS 需要区分成功 / 失败内存序；单个 `AcqRel` 或 `Release` 参数不能直接映射到所有硬件原子 API 的失败路径。

### 7.3 `AtomicShared<T>`（已在 v2 §4.1–§4.3 补齐与修正）

1. **安全 `load()` 的实现协议尚未给出**。“读取指针并增加 `strong_rc`”本身不能消除 Read-vs-Free；提案也承认需要差分计数或 Hazard 保护，但没有定义指针读取、保护发布、二次验证的次序，槽内差分计数的守恒与溢出，退出保护区后的释放规则，以及所选实现是否真正 lock-free。因此，“100% 无锁安全加载”目前仍是待证明目标。
2. **Treiber `push` 失败重试不成立**。`compare_exchange` 失败会消费并释放 `desired`，但 `push` 每轮都执行 `own new_node`。第一次 CAS 失败后，`new_node` 已被消费，下一轮不能继续使用。需要保留原引用、每轮构造副本，或让失败结果同时归还 `desired`；Q3 只增加“返回当前槽值”不能解决这个问题。
3. **泛型 `pop()` 返回元素不成立**。`return head_node.value` 对一般 `T: Send + Sync` 既不保证可复制，也不能从共享宿主移出独占字段。应限制元素类型、返回节点共享引用，或要求显式克隆。
4. **ABA 结论过宽**。持有 `expected` 强引用能阻止该对象地址被释放复用，可以阻止经典地址 ABA；但不能阻止同一个存活节点被移除后重新插入的**逻辑 ABA**。结论应限定为“防止因地址复用产生的 ABA”。

### 7.4 决策建议（针对 v1）

- **Q1、Q2**：命名及 `AtomicHeap` 禁止 `load` 可接受，先补静态对象和内存序规则。
- **Q3**：需重新设计失败结果，至少同时考虑当前值与未消费的 `desired`。
- `AtomicShared` 应先完成一份具体算法定稿及 Treiber 全路径推演，再决定是否拍板。
